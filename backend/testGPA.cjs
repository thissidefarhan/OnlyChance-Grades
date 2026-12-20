// GradePredict local integration test. Run from backend. No real student tokens or data.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {createRequire} = require('node:module');
const {once} = require('node:events');
const http = require('node:http');
const crypto = require('node:crypto');
const root = fs.existsSync('routes/gpa.js') ? process.cwd() : path.resolve('backend');
const load = createRequire(path.join(root,'package.json'));
const fixture = `
SET LOCAL search_path = pg_temp, pg_catalog;
CREATE TEMP TABLE student_roster AS
 SELECT i AS id, 1 AS batch_id, CASE WHEN i%2=1 THEN 'A' ELSE 'B' END AS section
 FROM generate_series(1,115) AS s(i);
CREATE TEMP TABLE students AS SELECT id AS student_id, 'synthetic'::text AS password_hash FROM student_roster;
CREATE TEMP TABLE courses AS
 SELECT i AS course_id, 'CA'||(709+2*i) AS course_code, 'theory'::text AS course_type
 FROM generate_series(1,5) AS s(i);
CREATE TEMP TABLE course_offerings AS
 SELECT course_id AS offering_id, course_id, 1 AS batch_id, 1 AS semester,
 CASE WHEN course_id=5 THEN 4 ELSE 3 END AS credits FROM courses;
CREATE TEMP TABLE grading_groups(group_id int,offering_id int,group_name text);
INSERT INTO grading_groups VALUES
 (1,1,'A'),(2,1,'B'),(3,2,'AB'),(4,3,'A'),(5,3,'B'),(6,4,'AB'),(7,5,'AB');
CREATE TEMP TABLE assessments AS
 SELECT group_id,group_id*10+n AS assessment_id,'CT'||n AS assessment_name,
 CASE WHEN group_id=1 THEN 15 ELSE 20 END AS max_marks
 FROM grading_groups CROSS JOIN generate_series(1,2) AS s(n);
CREATE TEMP TABLE enrollments AS
 SELECT id AS student_id,id*10+group_id AS enrollment_id,group_id
 FROM student_roster CROSS JOIN grading_groups WHERE group_name IN ('AB',section);
CREATE TEMP TABLE marks AS
 SELECT student_id,enrollment_id,assessment_id,group_id,
 (CASE WHEN student_id=1 THEN max_marks ELSE 5+(student_id%10) END)::numeric AS obtained_marks
 FROM enrollments JOIN assessments USING(group_id);
`;
async function main(){
 if(!fs.existsSync(path.join(root,'routes/gpa.js'))) throw Error('Run from GradePredict or GradePredict/backend.');
 process.chdir(root);
 load('dotenv').config({path:path.join(root,'.env'),quiet:true});
 process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');
 const jwt=load('jsonwebtoken'), pool=load('./db'), express=load('express');
 let client,server,passed=0;
 const original=pool.query;
 function check(label,actual,expected){
   assert.deepEqual(actual,expected,label);
   console.log('PASS  '+label); passed++;
 }
 try {
   client=await pool.connect();
   await client.query('BEGIN');
   await client.query(fixture);
   const count=await client.query('SELECT count(*)::int AS n FROM marks');
   check('115 students x 5 subjects x 2 tests', count.rows[0].n,1150);
   // Only the GPA route is mounted. Restrict its pool queries to the same temporary session.
   pool.query=(sql,args)=>{
     if(typeof sql!=='string'||!/^\s*(WITH|SELECT)\b/i.test(sql)||/\bpublic\s*\./i.test(sql)) throw Error('Unexpected GPA query');
     return client.query(sql,args);
   };
   const app=express();
   app.use('/api/analytics/gpa',load('./routes/gpa'));
   server=app.listen(0,'127.0.0.1');
   await once(server,'listening');
   async function get(id){
     const headers=id?{Authorization:'Bearer '+jwt.sign({studentId:id,sessionTag:load('./utils/sessionTag')('synthetic')},process.env.JWT_SECRET,{algorithm:'HS256',expiresIn:'1m'})}:{};
     return new Promise((resolve,reject)=>{
       const req=http.get({host:'127.0.0.1',port:server.address().port,path:'/api/analytics/gpa',headers},res=>{
         let data=''; res.on('data',c=>data+=c);
         res.on('end',()=>{try{
           if(!id) return resolve(res.statusCode);
           assert.equal(res.statusCode,200,'GPA route returned '+res.statusCode);
           resolve(JSON.parse(data));
         }catch(e){reject(e)}});
       });
       req.on('error',reject); req.setTimeout(10000,()=>req.destroy(Error('Request timeout')));
     });
   }
   check('Missing login token rejected',await get(null),401);
   const first=await get(1);
   for(const key of ['ct1','ct2','combined']){
     const g=first[key];
     check(key+' top student, 16 theory credits',[g.predictedSubjects,g.totalCredits,g.estimatedGPA],[5,16,10]);
   }
   const second=await get(2);
   check('Section B has five predictions',second.combined.predictedSubjects,5);
   await client.query('SAVEPOINT baseline');
   async function reset(){await client.query('ROLLBACK TO SAVEPOINT baseline')}
   await client.query('DELETE FROM marks WHERE group_id IN (1,4)');
   check('Section A Python and DLCO excluded, combined subjects retained',(await get(1)).combined.excludedSubjects,['CA711','CA715']);
   check('Section B unaffected by Section A removals',(await get(2)).combined,second.combined);
   await reset();
   await client.query('DELETE FROM marks WHERE student_id=1 AND assessment_id=62');
   const partial=await get(1);
   check('Missing DSA CT2 leaves CT1 intact',[partial.ct1.totalCredits,partial.ct2.totalCredits,partial.combined.totalCredits],[16,13,13]);
   await reset();
   await client.query('UPDATE marks SET obtained_marks=0 WHERE student_id=1 AND group_id=7');
   const low=(await get(1)).combined;
   check('Zero marks count, OS has four credits',[low.predictedSubjects,low.weightedPoints,low.estimatedGPA],[5,140,8.75]);
   await reset();
   await client.query('UPDATE marks SET obtained_marks=10 WHERE group_id=6');
   check('Zero spread withholds DSA prediction',(await get(1)).combined.excludedSubjects,['CA717']);
   await reset();
   await client.query('UPDATE marks SET obtained_marks=20 WHERE group_id=6 AND student_id<=12');
   check('12 tied at top across 11 S places, no arbitrary point value',(await get(1)).combined.excludedSubjects,['CA717']);
   await reset();
   await client.query('DELETE FROM marks WHERE student_id>22 AND group_id=6');
   check('22 of 115 below coverage threshold',(await get(1)).combined.excludedSubjects,['CA717']);
   await reset();
   await client.query('DELETE FROM marks WHERE student_id>23 AND group_id=6');
   check('23 of 115 reaches coverage threshold',(await get(1)).combined.predictedSubjects,5);
   await reset();
   await client.query('DELETE FROM marks');
   const none=(await get(1)).combined;
   check('No marks gives no GPA',[none.estimatedGPA,none.predictedSubjects],[null,0]);
   console.log('All '+passed+' checks passed.');
 } finally {
   if(server)server.close();
   pool.query=original;
   if(client){try{await client.query('ROLLBACK');console.log('Test transaction rolled back.')}finally{client.release(true)}}
   await pool.end();
 }
}
main().catch(e=>{console.error('FAIL:',e.message);process.exitCode=1});
