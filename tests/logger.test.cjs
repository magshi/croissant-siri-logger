const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname,'..','Code.gs'),'utf8');
function context(props = {}) {
  const ctx = vm.createContext({
    PropertiesService: {getScriptProperties:()=>({getProperty:k=>props[k]||null})},
    ContentService: {MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType:()=>JSON.parse(body)})},
    console
  });
  vm.runInContext(source,ctx);
  return expression=>vm.runInContext(expression,ctx);
}
test('configuration is read from script properties',()=>{
  const run=context({SPREADSHEET_ID:'example-id',TIMEZONE:'America/New_York'});
  assert.equal(run('spreadsheetId()'),'example-id');
  assert.equal(run('timezone()'),'America/New_York');
});
test('missing spreadsheet configuration fails closed',()=>{
  assert.throws(()=>context()('spreadsheetId()'),/Configure SPREADSHEET_ID/);
});
test('unauthenticated requests cannot reach spreadsheet services',()=>{
  const run=context({API_TOKEN:'fictional-secret'});
  const result=run("doPost({postData:{contents:JSON.stringify({token:'wrong',action:'last_insulin'})}})");
  assert.equal(result.success,false);
  assert.match(result.message,/Unauthorized/);
});
test('glucose requires positive whole numbers',()=>{
  const run=context();
  assert.equal(run('glucose(123)'),123);
  for(const input of ['0','-1','1.5','null','true','""']) assert.throws(()=>run('glucose('+input+')'));
});
test('fractional insulin doses accepted; malformed values rejected',()=>{
  const run=context();
  assert.equal(run('positive(1.25,"dose")'),1.25);
  for(const input of ['0','-1','null','true','"0x10"','"1e3"']) assert.throws(()=>run('positive('+input+',"dose")'));
});
test('previous day handles year and leap boundaries',()=>{
  const run=context();
  assert.equal(run('previousDay("2027-01-01")'),'2026-12-31');
  assert.equal(run('previousDay("2028-03-01")'),'2028-02-29');
});
test('stale record warning threshold',()=>{
  const run=context();
  assert.equal(run('ageWarning(new Date(0),new Date(86399999))'),'');
  assert.match(run('ageWarning(new Date(0),new Date(86400000))'),/1 day old/);
});
test('skip and occupied-dose descriptions are clear',()=>{
  const run=context();
  assert.equal(run('describeInsulin("SKIP","")'),'marked as skipped');
  assert.equal(run('describeInsulin("1.25","7:00 AM")'),'1.25 units at 7:00 AM');
});
