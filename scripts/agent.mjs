import { runPurchase } from '../lib/agent.mjs';
import { SERVICES } from '../lib/challenge.mjs';
let order=['search','analyze','extract'];
if(process.env.GEMINI_API_KEY){
  // Model chooses order only. It cannot set prices, recipients, keys or bypass the vault.
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-2.5-flash')+':generateContent',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
    body:JSON.stringify({contents:[{parts:[{text:'You are a research agent. Plan a workflow using services search, analyze and extract, each exactly once. Return only a JSON array of those three strings, in dependency order.'}]}],generationConfig:{responseMimeType:'application/json'}})
  });
  if(!response.ok)throw new Error('Gemini planning failed: '+response.status);
  const data=await response.json();
  const proposed=JSON.parse(data.candidates[0].content.parts[0].text);
  if(!Array.isArray(proposed)||proposed.length!==3||new Set(proposed).size!==3||proposed.some(x=>!Object.hasOwn(SERVICES,x)))throw new Error('Invalid model plan');
  order=proposed;
}
for(const service of order){
  const result=await runPurchase(service);
  console.log(JSON.stringify(result,null,2));
}
