'use strict';
// Use the existing development transporter unless Gmail API mode is enabled.
if (process.env.OTP_MAIL_MODE !== 'gmail-api') {
  module.exports = require('./mailer');
} else {
  const mime = require('nodemailer').createTransport({
    streamTransport: true, buffer: true, disableFileAccess: true, disableUrlAccess: true
  });
  let token, expires = 0, pending;
  async function refresh() {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({
        grant_type: 'refresh_token', client_id: process.env.GMAIL_CLIENT_ID,
        client_secret: process.env.GMAIL_CLIENT_SECRET, refresh_token: process.env.GMAIL_REFRESH_TOKEN
      })
    });
    if (!r.ok) throw Error('Gmail authorization failed (' + r.status + ')');
    const data = await r.json();
    if (!data.access_token) throw Error('Missing Gmail access token');
    token = data.access_token;
    expires = Date.now() + (Number(data.expires_in) - 90) * 1000;
    return token;
  }
  async function access() {
    if (token && Date.now() < expires) return token;
    return pending ||= refresh().finally(() => { pending = undefined; });
  }
  module.exports = { async sendMail({to, subject, html, text}) {
    if (typeof to !== 'string' || !/^\d{9}@nitt\.edu$/i.test(to)) throw Error('Invalid OTP recipient');
    for (const key of ['EMAIL_USER','GMAIL_CLIENT_ID','GMAIL_CLIENT_SECRET','GMAIL_REFRESH_TOKEN'])
      if (!process.env[key]) throw Error('Missing ' + key);
    const {message} = await mime.sendMail({
      from: {name:'OnlyChance-Grades',address:process.env.EMAIL_USER}, to, subject, html, text
    });
    const body = JSON.stringify({raw:message.toString('base64url')});
    for (let attempt=0; attempt<2; attempt++) {
      const auth = await access();
      const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'}, body
      });
      if (r.status===401 && !attempt) { if(token===auth) expires=0; continue; }
      if (!r.ok) throw Error('Gmail send failed ('+r.status+')');
      return {messageId:(await r.json()).id};
    }
  }};
}
