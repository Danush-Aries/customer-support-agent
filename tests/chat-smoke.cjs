const assert = require('node:assert/strict');
(async()=>{
 const base="http://127.0.0.1:"+(process.env.PORT || "3000");
 const post=async(body)=>fetch(base+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
 assert.equal((await fetch(base)).status,200);
 for(const content of ['reset password',[{type:'text',text:'reset password'}]]){
  const res=await post({messages:[{role:'user',content}]});
  assert.equal(res.status,503,'Valid messages must reach missing-key check');
  assert.match((await res.json()).error,/API key/);
 }
 for(const body of ['{',null,{}, {messages:[]},{messages:[{role:"assistant",content:"prefill"}]},{messages:[{role:"user",content:"  "}]},{messages:[{role:'system',content:'invalid'}]},{messages:[{role:'user',content:[{type:'text',text:17}]}]},{messages:[{role:'user',content:7}]}]){
  const res=await post(body);
  assert.equal(res.status,400,'Invalid input: '+JSON.stringify(body));
 }
 assert.equal((await post({messages:[{role:"user",content:"a".repeat(256*1024)}]})).status,413);
 console.log('PASS: production server, string and content-block messages, malformed JSON, missing API key');
})().catch(e=>{console.error(e);process.exitCode=1});
