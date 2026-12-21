const express=require('express');
const pool=require('../db');
const authenticate=require('../middleware/authMiddleware');
const predictGrade=require('../utils/gradePredictor');
const calculateGPA=require('../utils/sgpaCalculator');
const router=express.Router();
let ready;
function init(){
  if(!ready)ready=pool.query(`CREATE TABLE IF NOT EXISTS oc_public_top12 (
    student_id INTEGER PRIMARY KEY REFERENCES students(student_id) ON DELETE CASCADE,
    opted_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`).catch(e=>{ready=null;throw e});
  return ready;
}
const handle=fn=>async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  try{await init();await fn(req,res)}catch(err){next(err)}
};
router.get('/me',authenticate,handle(async(req,res)=>{
  const r=await pool.query('SELECT 1 FROM oc_public_top12 WHERE student_id=$1',[req.studentId]);
  res.json({visible:r.rows.length>0});
}));
router.post('/me',authenticate,handle(async(req,res)=>{
  const visible=req.body?.visible;
  if(typeof visible!=='boolean')return res.status(400).json({message:'Choose a sharing preference.'});
  await pool.query(visible?'INSERT INTO oc_public_top12(student_id) VALUES($1) ON CONFLICT DO NOTHING':
    'DELETE FROM oc_public_top12 WHERE student_id=$1',[req.studentId]);
  res.json({visible});
}));
const query=`WITH scores AS (

                SELECT
                    e.student_id,
                    e.group_id,
                    a.assessment_name AS exam,
                    m.obtained_marks AS score

                FROM enrollments e

                JOIN marks m
                    ON e.enrollment_id = m.enrollment_id

                JOIN assessments a
                    ON m.assessment_id = a.assessment_id

                WHERE a.assessment_name IN ('CT1', 'CT2') AND m.obtained_marks IS NOT NULL

                UNION ALL

                SELECT
                    e.student_id,
                    e.group_id,
                    'Combined' AS exam,
                    SUM(m.obtained_marks) AS score

                FROM enrollments e

                JOIN marks m
                    ON e.enrollment_id = m.enrollment_id

                JOIN assessments a
                    ON m.assessment_id = a.assessment_id

                WHERE a.assessment_name IN ('CT1', 'CT2') AND m.obtained_marks IS NOT NULL

                GROUP BY e.student_id, e.group_id

                HAVING COUNT(DISTINCT a.assessment_name) = 2
            ),

            ranked_scores AS (

                SELECT
                    student_id,
                    group_id,
                    exam,
                    score,

                    COUNT(*) OVER (
                        PARTITION BY group_id, exam
                    ) AS participants,

                    AVG(score) OVER (
                        PARTITION BY group_id, exam
                    ) AS average_marks,

                    STDDEV_POP(score) OVER (
                        PARTITION BY group_id, exam
                    ) AS std_dev,

                    RANK() OVER (
                        PARTITION BY group_id, exam
                        ORDER BY score DESC
                    ) AS student_rank,

                    COUNT(*) OVER (
                        PARTITION BY group_id, exam, score
                    ) AS tied_students

                FROM scores
            )

            , maths_ready AS (
                SELECT EXISTS (
                    SELECT 1 FROM ranked_scores r
                    JOIN grading_groups g ON g.group_id=r.group_id
                    JOIN course_offerings o ON o.offering_id=g.offering_id
                    JOIN courses c ON c.course_id=o.course_id
                    JOIN students st ON st.student_id=r.student_id AND st.batch_id=o.batch_id
                    WHERE c.course_code='CA713' AND o.semester=1 AND g.group_name='AB'
                      AND st.roll_number::text LIKE '205126%' AND r.exam='Combined'
                      AND r.std_dev>0 AND r.participants>=10
                      AND r.participants*5 >= (SELECT COUNT(*) FROM student_roster sr WHERE sr.batch_id=o.batch_id)
                ) AS ready
            ), shared AS (
            SELECT s.roll_number,
                c.course_code,
                co.credits,
                exams.exam,
                rs.score,
                rs.participants,
                rs.average_marks,
                rs.std_dev,
                rs.student_rank,
                rs.tied_students,

                (
                    SELECT COUNT(*)
                    FROM student_roster sr

                    WHERE sr.batch_id = co.batch_id

                    AND (
                        gg.group_name = 'AB'
                        OR sr.section = gg.group_name
                    )
                ) AS total_students

            FROM enrollments e

            JOIN grading_groups gg
                ON e.group_id = gg.group_id

            JOIN course_offerings co
                ON gg.offering_id = co.offering_id

            JOIN courses c
                ON co.course_id = c.course_id

            CROSS JOIN (
                VALUES ('CT1'), ('CT2'), ('Combined')
            ) AS exams(exam)

            LEFT JOIN ranked_scores rs
                ON rs.student_id = e.student_id
                AND rs.group_id = e.group_id
                AND rs.exam = exams.exam

            JOIN students s ON s.student_id = e.student_id
            JOIN oc_public_top12 opt ON opt.student_id = e.student_id
            WHERE exams.exam = 'Combined' AND s.batch_id = co.batch_id
            AND co.semester = 1
            AND c.course_type = 'theory'

            )
            SELECT maths_ready.ready, shared.* FROM maths_ready LEFT JOIN shared ON TRUE
            ORDER BY shared.course_code`;
function leaderboard(rows, includeMaths=true){
 const required=includeMaths?'CA711,CA713,CA715,CA717,CA719':'CA711,CA715,CA717,CA719';
 const students=new Map();
 for(const row of rows){
    if(!includeMaths && row.course_code==='CA713')continue;
    const roll=String(row.roll_number);
    if(!/^205126\d{3}$/.test(roll))continue;
    if(!students.has(roll))students.set(roll,[]);
    const data={Combined:students.get(roll)};
            const score = row.score === null
                ? null
                : Number(row.score);

            const average = Number(row.average_marks);
            const stdDev = Number(row.std_dev);

            const zScore =
                score !== null && stdDev > 0
                    ? (score - average) / stdDev
                    : null;

            const prediction = score !== null
                ? predictGrade({
                    zScore,
                    rank: Number(row.student_rank),
                    participants: Number(row.participants),
                    totalStudents: Number(row.total_students),
                    tiedStudents: Number(row.tied_students)
                })
                : {
                    grade: null,
                    gradePoint: null
                };

            data[row.exam].push({
                courseCode: row.course_code,
                credits: Number(row.credits),
                predictedGrade: prediction.grade,
                predictedGradePoint: prediction.gradePoint
            });

 }
 const board=[];
 for(const [rollNumber,subjects] of students){
    if(subjects.map(x=>x.courseCode).sort().join(',')!==required)continue;
    const g=calculateGPA(subjects);
    if(Number(g.predictedSubjects)!==subjects.length||g.estimatedGPA==null)continue;
    const estimate=Number(g.estimatedGPA);
    if(Number.isFinite(estimate)&&estimate>=0&&estimate<=10)board.push({rollNumber,estimate:Number(estimate.toFixed(2))});
 }
 return board.sort((a,b)=>b.estimate-a.estimate||a.rollNumber.localeCompare(b.rollNumber)).slice(0,12);
}
// Keep the original five-subject endpoint for older, already-open pages.
router.get('/standings',handle(async(req,res)=>{
 const {rows}=await pool.query(query);
 const includeMaths=rows[0]?.ready===true;
 res.json({provisional:!includeMaths,rows:leaderboard(rows,includeMaths)});
}));
router.get('/',handle(async(req,res)=>{
 const result=await pool.query(query);
 res.json(leaderboard(result.rows));
}));
router.ensureSharingTable = init;
module.exports=router;
