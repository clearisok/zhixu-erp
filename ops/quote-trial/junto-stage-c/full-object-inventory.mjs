// Read-only full S3 inventory for this one maintenance window. No upstream calls.
import {loadServerConfig} from '/app/dist/server/server/config.js';
import {S3Client,ListBucketsCommand,ListObjectsV2Command,GetBucketVersioningCommand,ListMultipartUploadsCommand} from '/app/node_modules/@aws-sdk/client-s3/dist-cjs/index.js';
import pg from '/app/node_modules/pg/lib/index.js';
const cfg=loadServerConfig(),s=cfg.attachmentStorage;
const client=new S3Client({endpoint:s.endpoint,region:s.region,forcePathStyle:s.forcePathStyle,credentials:{accessKeyId:s.accessKeyId,secretAccessKey:s.secretAccessKey},maxAttempts:1});
const db=new pg.Pool({connectionString:cfg.databaseUrl});
try{
 const buckets=(await client.send(new ListBucketsCommand({}))).Buckets||[],objects=[];
 for(const b of buckets){
  const version=await client.send(new GetBucketVersioningCommand({Bucket:b.Name}));
  if(version.Status)throw Error('versioned_bucket_requires_complete_version_backup');
  const uploads=await client.send(new ListMultipartUploadsCommand({Bucket:b.Name}));
  if(uploads.IsTruncated||uploads.Uploads?.length)throw Error('multipart_upload_not_drained');
  let token;
  do{const r=await client.send(new ListObjectsV2Command({Bucket:b.Name,ContinuationToken:token}));
   for(const x of r.Contents||[])objects.push({bucket:b.Name,key:x.Key,bytes:x.Size,etag:x.ETag,modified:x.LastModified?.toISOString()});
   token=r.IsTruncated?r.NextContinuationToken:null;if(r.IsTruncated&&!token)throw Error('incomplete_inventory');
  }while(token);
 }
 const refs=(await db.query("SELECT storage_container,storage_key FROM quote_attachments WHERE lifecycle='available'")).rows;
 const keys=objects.map(x=>x.bucket+'\0'+x.key).sort(),expected=refs.map(x=>x.storage_container+'\0'+x.storage_key).sort();
 if(JSON.stringify(keys)!==JSON.stringify(expected))throw Error('unreferenced_objects_require_full_backup_extension');
 console.log(JSON.stringify({contract:'weaveops-full-s3-inventory.v1',buckets:buckets.map(x=>x.Name).sort(),objects:objects.sort((a,b)=>(a.bucket+'\0'+a.key).localeCompare(b.bucket+'\0'+b.key)),versioning:false,multipart:0,allObjectsExactlyReferenced:true}));
}catch{console.error('FULL_OBJECT_INVENTORY_FAILED');process.exitCode=1;}
finally{client.destroy();await db.end();}
