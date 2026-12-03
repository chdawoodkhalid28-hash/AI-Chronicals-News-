import test from "node:test";
import assert from "node:assert/strict";
import { saveUploadedMedia } from "../lib/media-upload.js";

const originalEnv={...process.env};
test.afterEach(()=>{process.env={...originalEnv};});

function configure(){
 process.env.BLOB_READ_WRITE_TOKEN="test-token";
 process.env.SUPABASE_URL="https://example.supabase.co";
 process.env.SUPABASE_SERVICE_ROLE_KEY1="test-service-key";
}
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const mp4=Buffer.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,0,0]);

test("private image upload stores optional alt text and AI disclosure with article association",async()=>{
 configure();let record,uploaded;
 const result=await saveUploadedMedia({
  data:png.toString("base64"),mimeType:"image/png",altText:"",
  sourceCredit:"AI-generated illustration",aiGenerated:true,
  articleId:"123e4567-e89b-12d3-a456-426614174000"
 },{
  findArticle:async()=>[{id:"123e4567-e89b-12d3-a456-426614174000"}],
  upload:async(path,bytes,options)=>{uploaded={path,bytes,options};return{pathname:path};},
  insert:async value=>{record=value;return[{id:"asset-1",...value}];}
 });
 assert.equal(result.mediaType,"image");
 assert.equal(result.rightsStatus,"pending_review");
 assert.equal(record.alt_text,"");
 assert.equal(record.ai_generated,true);
 assert.equal(record.article_id,"123e4567-e89b-12d3-a456-426614174000");
 assert.equal(uploaded.options.access,"private");
 assert.equal(uploaded.options.contentType,"image/png");
});

test("private video upload accepts MP4 and persists video metadata",async()=>{
 configure();let record;
 const result=await saveUploadedMedia({data:mp4.toString("base64"),mimeType:"video/mp4",sourceCredit:"Licensed footage",rightsStatus:"licensed"},{
  upload:async(path,bytes,options)=>({pathname:path}),
  insert:async value=>{record=value;return[{id:"asset-2",...value}];}
 });
 assert.equal(result.mediaType,"video");
 assert.equal(record.media_type,"video");
 assert.equal(record.rights_status,"licensed");
 assert.equal(record.ai_generated,false);
});

test("upload rejects spoofed MIME types before storage",async()=>{
 configure();let uploads=0;
 await assert.rejects(()=>saveUploadedMedia({data:Buffer.from("not a png").toString("base64"),mimeType:"image/png"},{upload:async()=>{uploads++;}}),/contents do not match/);
 assert.equal(uploads,0);
});

test("upload enforces the serverless 3 MB limit",async()=>{
 configure();
 const oversized=Buffer.alloc(3*1024*1024+1,0);
 await assert.rejects(()=>saveUploadedMedia({data:oversized.toString("base64"),mimeType:"video/mp4"}),error=>error.statusCode===413);
});

test("story association must reference an existing article",async()=>{
 configure();
 await assert.rejects(()=>saveUploadedMedia({data:png.toString("base64"),mimeType:"image/png",articleId:"123e4567-e89b-12d3-a456-426614174000"},{findArticle:async()=>[]}),error=>error.code==="ARTICLE_NOT_FOUND");
});

test("blob is rolled back when media metadata insert fails",async()=>{
 configure();let removed="";
 await assert.rejects(()=>saveUploadedMedia({data:png.toString("base64"),mimeType:"image/png"},{upload:async path=>({pathname:path}),insert:async()=>{throw new Error("db down");},remove:async path=>{removed=path;}}),/db down/);
 assert.match(removed,/^newsroom-media\\//);
});
