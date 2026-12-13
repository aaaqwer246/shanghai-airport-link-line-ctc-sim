'use strict';
// node _tools/check_project.cjs [--browser]：分进程运行，单项失败仍完成其余检查。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const browser=process.argv.includes('--browser'),files=fs.readdirSync(__dirname).filter(f=>/^test_.*\.(?:cjs|js)$/.test(f)).filter(f=>browser===/chromium|playwright/.test(fs.readFileSync(path.join(__dirname,f),'utf8')));
const results=[];
async function run(file){
 return new Promise(resolve=>{
  const start=Date.now(),child=spawn(process.execPath,['--max-old-space-size=1024',path.join(__dirname,file)],{cwd:path.join(__dirname,'..'),windowsHide:true});
  let output='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},180000);
  child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  child.on('error',e=>output+=e.message);
  child.on('close',code=>{clearTimeout(timer);const result={file,passed:code===0&&!timedOut,code,timedOut,seconds:(Date.now()-start)/1000,output};results.push(result);console.log(result.passed?'PASS':'FAIL',file,result.seconds+'s');if(!result.passed)console.log(output.slice(-3500));resolve();});
 });
}
(async()=>{
 const queue=files.slice();await Promise.all(Array.from({length:2},async()=>{while(queue.length)await run(queue.shift());}));
 const report=path.join(os.tmpdir(),'airport-project-audit-'+(browser?'browser':'model')+'.json');fs.writeFileSync(report,JSON.stringify(results,null,2));
 console.log(results.filter(r=>r.passed).length+'/'+files.length+' suites passed. Report: '+report);if(results.some(r=>!r.passed))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
