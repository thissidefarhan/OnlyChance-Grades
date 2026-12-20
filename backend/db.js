// OnlyChance Neon connection v1
require('dotenv').config({path:require('node:path').join(__dirname,'.env'),quiet:true});
if(process.env.NODE_ENV==='production'||process.env.ONLYCHANCE_DB==='neon'){
function neonPool(Pool,value){
 let u,options;
 try{
  u=new URL(value);
  if(!['postgres:','postgresql:'].includes(u.protocol)||!u.hostname.endsWith('.neon.tech')||
     !u.username||!u.password||u.hash||(u.port&&u.port!=='5432')||u.pathname!=='/neondb')throw Error();
  options={host:u.hostname,port:5432,database:'neondb',user:decodeURIComponent(u.username),
   password:decodeURIComponent(u.password),ssl:{rejectUnauthorized:true,servername:u.hostname},
   enableChannelBinding:true,max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:20000,
   application_name:'OnlyChance-Grades'};
 }catch{throw Error('Check NEON_DATABASE_URL for neondb.')}
 const pool=new Pool(options);
 pool.on('error',()=>console.error('Idle Neon connection closed unexpectedly.'));
 return pool;
}
 module.exports=neonPool(require('pg').Pool,process.env.NEON_DATABASE_URL);
 console.log('Database target: Neon (neondb)');
}else{
const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT)
});

module.exports = pool;
}
