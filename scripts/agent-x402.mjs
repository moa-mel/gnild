import {runX402Purchase} from '../lib/x402.mjs';
import {SERVICES} from '../lib/challenge.mjs';
let order=['search','analyze','extract'];
if(process.env.GEMINI_API_KEY){
 const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(process.env.GEMINI_MODEL||'gemini-2.5-flash')+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},body:JSON.stringify({contents:[{parts:[{text:'Plan a workflow with service IDs search, analyze, extract, each exactly once. Return a JSON array of those three strings in dependency order.'}]}],generationConfig:{responseMimeType:'application/json'}})});
 if(!response.ok)throw new Error('Gemini planning failed: '+response.status);
 const data=await response.json();const plan=JSON.parse(data.candidates[0].content.parts[0].text);
 if(!Array.isArray(plan)||plan.length!==3||new Set(plan).size!==3||plan.some(x=>!Object.hasOwn(SERVICES,x)))throw new Error('Invalid plan');
 order=plan;
}
for(const service of order){
 const result=await runX402Purchase(service);console.log(JSON.stringify(result,null,2));
 if(result.status==='not_confirmed')break;
}
