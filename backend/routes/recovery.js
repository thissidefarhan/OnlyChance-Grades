// Single-process local development. Reset entries expire on restart.
const express = require('express');
const {rateLimit} = require('express-rate-limit');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const transport = require('../otpMailer');
const router = express.Router();
const pending = new Map();
const validRoll = roll => typeof roll==='string' && /^[0-9]{9}$/.test(roll);
const hashCode = (roll,code) => crypto.createHmac('sha256',process.env.OTP_SECRET)
    .update('reset:'+roll+':'+code).digest();
const limit = n=>rateLimit({windowMs:15*60000,limit:n,message:{message:'Too many requests. Try again in 15 minutes.'}});
// OnlyChance account-first flow. Mounted before the signup routes.
async function accountStep(req,res,next){
  const roll=req.body?.rollNumber;
  if(!validRoll(roll))return res.status(400).json({message:"Enter a nine-digit roll number."});
  try{
    const {rows}=await pool.query("SELECT 1 FROM students WHERE roll_number=$1",[roll]);
    if(rows.length)return res.json({registered:true});
    if(req.path==='/account-step')return res.json({registered:false});
    return next();
  }catch{ return res.status(503).json({message:"Unable to check your account. Try again shortly."}); }
}
router.post('/account-step',limit(20),accountStep);
router.post('/send-otp',limit(15),accountStep);
router.post('/verify-otp',limit(30),accountStep);
const grants=new Map();
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
router.post('/forgot-password',limit(10),async(req,res)=>{
  const roll=req.body?.rollNumber;
  if(!validRoll(roll))return res.status(400).json({message:'Enter a valid roll number.'});
  try{
    const {rows}=await pool.query('SELECT student_id, password_hash FROM students WHERE roll_number=$1',[roll]);
    if(!rows.length)return res.status(400).json({message:'Return to the roll number screen to create your account.'});
    const now=Date.now(), previous=pending.get(roll);
    if(previous?.sending)return res.status(429).json({message:'A request is in progress. Please wait.'});
    if(previous?.until>now)return res.json({retryAfter:Math.ceil((previous.until-now)/1000)});
    const code=String(crypto.randomInt(100000,1000000));
    const entry={digest:hashCode(roll,code),until:now+60000,expires:now+300000,tries:0,user:rows[0],sending:true};
    pending.set(roll,entry);
    function clear(){if(pending.get(roll)===entry)pending.delete(roll)}
    setTimeout(clear,300000).unref();
    try{
      await transport.sendMail({from:process.env.EMAIL_USER,to:roll+'@nitt.edu',
        subject:'OnlyChance-Grades | Password reset',
        text:'Your password reset code is '+code+'. It expires in 5 minutes. Never share this code. If you did not request this, ignore this email.'});
    }catch{clear();return res.status(502).json({message:'Could not send email. Please try again.'});}
    entry.sending=false;
    res.json({retryAfter:Math.max(0,Math.ceil((entry.until-Date.now())/1000))});
  }catch{res.status(503).json({message:'Could not request a reset code.'});}
});
router.post('/verify-reset-otp',limit(25),(req,res)=>{
  const {rollNumber:roll,otp}=req.body||{};
  const deny=()=>res.status(400).json({message:'Incorrect or expired OTP. Use the newest code or request a new one.'});
  if(!validRoll(roll)||typeof otp!=='string'||!/^\d{6}$/.test(otp))return deny();
  const item=pending.get(roll);
  if(!item||item.sending||item.used||item.tries>=5||item.expires<=Date.now())return deny();
  item.tries++;
  if(!crypto.timingSafeEqual(item.digest,hashCode(roll,otp)))return deny();
  item.used=true;
  const resetToken=crypto.randomBytes(32).toString('hex');
  const id=digest(resetToken);
  grants.set(id,{roll,user:item.user,expires:Date.now()+600000});
  setTimeout(()=>grants.delete(id),600000).unref();
  res.set('Cache-Control','no-store').json({resetToken});
});
router.post('/reset-password',limit(15),async(req,res)=>{
  const {rollNumber:roll,resetToken,password}=req.body||{};
  const deny=()=>res.status(400).json({message:'Verification expired. Start password recovery again.'});
  if(!validRoll(roll)||typeof resetToken!=='string'||!/^[a-f0-9]{64}$/.test(resetToken))return deny();
  const id=digest(resetToken),grant=grants.get(id);
  if(!grant||grant.roll!==roll||grant.expires<=Date.now())return deny();
  if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72)
    return res.status(400).json({message:'Use at least 12 characters and at most 72 bytes.'});
  grants.delete(id);
  try{
    const hash=await bcrypt.hash(password,12);
    const result=await pool.query('UPDATE students SET password_hash=$1 WHERE student_id=$2 AND password_hash=$3',
       [hash,grant.user.student_id,grant.user.password_hash]);
    if(result.rowCount!==1)return deny();
    pending.delete(roll);
    res.json({message:'Password updated. Log in again.'});
  }catch{res.status(500).json({message:'Reset failed. Start password recovery again.'});}
});
module.exports=router;
