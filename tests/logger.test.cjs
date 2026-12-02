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

test('remarks reject empty, non-text and oversized input',()=>{
  const run=context();
  assert.equal(run('remarkText("  Ate breakfast  ")'),'Ate breakfast');
  for(const input of ['null','123','""','"   "',' "x".repeat(2001) ']) assert.throws(()=>run('remarkText('+input+')'));
});
test('remarks append with timestamp and preserve existing text',()=>{
  const ctx=vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
    Utilities:{formatDate:()=> '4:15 PM'},
    SpreadsheetApp:{flush:()=>{}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType:()=>JSON.parse(body)})}
  });
  vm.runInContext(source,ctx);
  let stored='Breakfast eaten';
  ctx.row={number:7,sheet:{getRange:(r,c)=>{
    assert.equal(r,7); assert.equal(c,31);
    return {getFormula:()=>'',getValue:()=>stored,setValue:v=>{stored=v;}};
  }}};
  const result=vm.runInContext('appendRemark(row,"Ate dinner",new Date())',ctx);
  assert.equal(result.success,true);
  assert.equal(stored,'Breakfast eaten\n4:15 PM: Ate dinner');
  vm.runInContext('appendRemark(row,"=1+1",new Date())',ctx);
  assert.equal(stored,'Breakfast eaten\n4:15 PM: Ate dinner\n4:15 PM: =1+1');
});
test('remarks refuse to overwrite formula cells',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(source,ctx);
  ctx.row={number:7,sheet:{getRange:()=>({getFormula:()=> '=A1',setValue:()=>assert.fail('must not write')})}};
  assert.throws(()=>vm.runInContext('appendRemark(row,"note",new Date())',ctx),/formula/);
});
