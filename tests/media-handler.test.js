import test from "node:test";
import assert from "node:assert/strict";
import { createMediaHandler } from "../lib/media-handler.js";
import { adminSessionHeaders } from "./admin-session-fixture.js";

const originalEnv={...process.env};
const ID="123e4567-e89b-12d3-a456-426614174000";
function response(){
 return {statusCode:200,headers:{},body:null,sent:null,setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;},send(v){this.sent=v;return this;}};
}
function env(){process.env.ADMIN_PASSWORD="test-admin";process.env.BLOB_READ_WRITE_TOKEN="test-blob";process.env.SUPABASE_URL="https://test.supabase.co";process.env.SUPABASE_SERVICE_ROLE_KEY1="test-service";}
test.afterEach(()=>{process.env={...originalEnv};});

test("media manager rejects unauthenticated requests before storage calls",async()=>{
 env();let calls=0;const handler=createMediaHandler({save:async()=>{calls++;}});
 const res=response();await handler({method:"POST",headers:{},body:{}},res);
 assert.equal(res.statusCode,401);assert.equal(calls,0);
});

test("media upload returns a private asset and explicit AI-generated disclosure",async()=>{
 env();let saved;
 const handler=createMediaHandler({save:async input=>{saved=input;return{id:"asset-1",mediaType:"image"};}});
 const res=response();
 await handler({method:"POST",headers:adminSessionHeaders("test-admin"),body:{data:"synthetic",aiGenerated:true}},res);
 assert.equal(res.statusCode,201);assert.equal(saved.aiGenerated,true);
 assert.equal(res.body.aiLabel,"AI-GENERATED");assert.equal(res.body.publication,"DISABLED");
});

test("media library lists metadata without exposing Blob URLs",async()=>{
 env();const handler=createMediaHandler({list:async()=>[{id:"asset-1",media_type:"video",rights_status:"pending_review"}]});
 const res=response();await handler({method:"GET",headers:adminSessionHeaders("test-admin"),query:{}},res);
 assert.equal(res.statusCode,200);assert.equal(res.body.items[0].media_type,"video");
 assert.equal("url" in res.body.items[0],false);
});

test("media preview streams private bytes with the stored media type",async()=>{
 env();const bytes=new Uint8Array([0,0,0,24,102,116,121,112]);
 const handler=createMediaHandler({
  find:async()=>[{id:ID,blob_pathname:"newsroom-media/test.mp4",media_type:"video"}],
  getBlob:async()=>({statusCode:200,stream:new ReadableStream({start(c){c.enqueue(bytes);c.close();}})})
 });
 const res=response();await handler({method:"GET",headers:adminSessionHeaders("test-admin"),query:{id:ID}},res);
 assert.equal(res.statusCode,200);assert.equal(res.headers["Content-Type"],"video/mp4");
 assert.deepEqual([...res.sent],[...bytes]);
});

test("metadata patch supports optional alt text and article association",async()=>{
 env();let patched;
 const handler=createMediaHandler({
  update:async(id,body)=>{patched={id,body};return[];}
 });
 const res=response();await handler({method:"PATCH",headers:adminSessionHeaders("test-admin"),body:{id:ID,altText:"",sourceCredit:"Licensed",rightsStatus:"licensed",articleId:null}},res);
 assert.equal(res.statusCode,200);assert.equal(patched.body.alt_text,"");
 assert.equal(patched.body.article_id,null);assert.equal(patched.body.rights_status,"licensed");
});

test("media deletion records a retryable tombstone before deleting Blob and metadata",async()=>{
 env();const calls=[];
 const handler=createMediaHandler({
  find:async()=>[{id:ID,blob_pathname:"newsroom-media/test.png",deletion_pending:false,blob_deleted_at:null}],
  update:async(id,patch)=>calls.push(["update",id,patch]),
  delBlob:async(path)=>calls.push(["blob",path]),
  removeRecord:async(id)=>calls.push(["record",id])
 });
 const res=response();await handler({method:"DELETE",headers:adminSessionHeaders("test-admin"),query:{id:ID},body:{}},res);
 assert.equal(res.statusCode,200);
 assert.deepEqual(calls.map(x=>x[0]),["update","blob","update","record"]);
 assert.equal(calls[0][2].deletion_pending,true);
 assert.ok(calls[2][2].blob_deleted_at);
});

test("media deletion fails closed when retryable migration columns are absent",async()=>{
 env();let blobCalls=0;let recordCalls=0;
 const handler=createMediaHandler({
  find:async()=>[{id:ID,blob_pathname:"newsroom-media/test.png"}],
  delBlob:async()=>{blobCalls++;},
  removeRecord:async()=>{recordCalls++;}
 });
 const res=response();await handler({method:"DELETE",headers:adminSessionHeaders("test-admin"),query:{id:ID},body:{}},res);
 assert.equal(res.statusCode,503);
 assert.equal(blobCalls,0);
 assert.equal(recordCalls,0);
});

test("media deletion preserves its retryable tombstone when private Blob deletion fails",async()=>{
 env();const calls=[];
 const handler=createMediaHandler({
  find:async()=>[{id:ID,blob_pathname:"newsroom-media/test.png",deletion_pending:false,blob_deleted_at:null}],
  update:async(id,patch)=>calls.push(["update",patch]),
  delBlob:async()=>{calls.push(["blob"]);throw new Error("simulated storage failure");},
  removeRecord:async()=>calls.push(["record"])
 });
 const res=response();await handler({method:"DELETE",headers:adminSessionHeaders("test-admin"),query:{id:ID},body:{}},res);
 assert.equal(res.statusCode,502);
 assert.deepEqual(calls,[["update",{deletion_pending:true}],["blob"]]);
});

test("media deletion can resume after Blob deletion when metadata removal previously failed",async()=>{
 env();const calls=[];
 const handler=createMediaHandler({
  find:async()=>[{id:ID,blob_pathname:"newsroom-media/test.png",deletion_pending:true,blob_deleted_at:"2026-12-11T00:00:00.000Z"}],
  update:async(id,patch)=>calls.push(["update",patch]),
  delBlob:async()=>calls.push(["blob"]),
  removeRecord:async(id)=>{calls.push(["record",id]);}
 });
 const res=response();await handler({method:"DELETE",headers:adminSessionHeaders("test-admin"),query:{id:ID},body:{}},res);
 assert.equal(res.statusCode,200);
 assert.deepEqual(calls,[["record",ID]]);
});
