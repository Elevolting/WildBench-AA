import assert from "node:assert/strict";
import {test} from "node:test";
import type {ChangeEvent, InputHTMLAttributes} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {DateField} from "../src/app/builder/chart-library/chart-edit-inputs";

// Mount the real input with React's server dispatcher and call its actual
// change handler. Only the input element's validity port is synthetic.
function capture(required:boolean){
  const accepted:(number|null)[]=[];
  let props!:InputHTMLAttributes<HTMLInputElement>;
  function Input(){
    const el=DateField({value:1704157323004,label:"UTC",required,onChange:v=>accepted.push(v)});
    props=el.props as InputHTMLAttributes<HTMLInputElement>;
    return el;
  }
  renderToStaticMarkup(<Input/>);
  assert.equal(props.type,"text");assert.equal(props.required,required);
  let issue="";return {accepted,edit(value:string){
    const field={value,setCustomValidity(message:string){issue=message;}};
    props.onChange!({currentTarget:field} as ChangeEvent<HTMLInputElement>);
    return {issue,valid:issue==="" && !(required&&value==="")};
  }};
}
test("required UTC edits cannot accept a visual blank as the previous timestamp",()=>{
  const field=capture(true);
  for(const raw of [" ","\u3000","\u00a0"," \t\u3000"]){
    const read=field.edit(raw);assert.equal(read.valid,false);assert.match(read.issue,/不能只含空白/);
    assert.deepEqual(field.accepted,[]);
  }
  // The genuine empty string already has native valueMissing; preserve that path.
  assert.deepEqual(field.edit(""),{issue:"",valid:false});assert.deepEqual(field.accepted,[]);
  assert.equal(field.edit("2023-02-29").valid,false);assert.deepEqual(field.accepted,[]);
  assert.deepEqual(field.edit(" 2024-02-29T01:02:03.004Z "),{issue:"",valid:true});
  assert.deepEqual(field.accepted,[Date.UTC(2024,1,29,1,2,3,4)]);
  assert.equal(field.edit("0").valid,true);assert.equal(field.edit("12.125").valid,true);
  assert.deepEqual(field.accepted.slice(1),[0,12.125]);
});
test("an optional date field still clears to null and keeps the established invalid-date message",()=>{
  const field=capture(false);
  for(const raw of [""," ","\u3000","\u00a0"])assert.deepEqual(field.edit(raw),{issue:"",valid:true});
  assert.deepEqual(field.accepted,[null,null,null,null]);
  assert.deepEqual(field.edit("2024-02-30"),{issue:"请输入有效的 UTC 日期、ISO 时间或时间戳（毫秒）。",valid:false});
  assert.equal(field.accepted.length,4);
});
