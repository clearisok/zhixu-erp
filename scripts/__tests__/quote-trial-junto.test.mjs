import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { validateTrial, validateComposeTarget, JUNTO_DATABASE_IMAGE, JUNTO_TAILSCALE_IP } from '../../ops/quote-trial/trial.mjs';

const values={TRIAL_PROJECT:'zhixu-quote-trial-junto-synthetic',TRIAL_PORT:'18443',TRIAL_COMMIT:'a'.repeat(40),TRIAL_IMAGE:'sha256:'+'b'.repeat(64),TRIAL_DATABASE_IMAGE:JUNTO_DATABASE_IMAGE,TRIAL_BUILD_ID:'synthetic',TRIAL_BUILD_TIME:'2026-12-03T00:00:00Z',TRIAL_HTTPS_ORIGIN:'https://localhost:18443',TRIAL_ACCESS_PROFILE:'tailscale',TRIAL_BIND_HOST:JUNTO_TAILSCALE_IP,TRIAL_PUBLIC_HTTPS_ORIGIN:`https://${JUNTO_TAILSCALE_IP}:18443`,TRIAL_LOCAL_OBJECTS:'true',TRIAL_S3_ENDPOINT:'https://objects-tls:8443',TRIAL_S3_PATH_STYLE:'true',TRIAL_S3_BUCKET:'synthetic',TRIAL_S3_REGION:'us-east-1',TRIAL_DB_PASSWORD:'synthetic-only',TRIAL_ADMIN_PASSWORD:'synthetic-only',TRIAL_SECRET_ID_FILE:'/synthetic/id',TRIAL_SECRET_KEY_FILE:'/synthetic/key',TRIAL_TLS_CA_FILE:'/synthetic/ca',TRIAL_TLS_CERT_FILE:'/synthetic/cert',TRIAL_TLS_KEY_FILE:'/synthetic/tls-key'};

test('Junto tailnet profile pins the five-service target, origin, bind and existing PG16 image',()=>{
  const safe=validateTrial(values);
  assert.equal(safe.bindHost,JUNTO_TAILSCALE_IP);
  assert.equal(safe.origin,values.TRIAL_HTTPS_ORIGIN);
  assert.equal(safe.browserOrigin,values.TRIAL_PUBLIC_HTTPS_ORIGIN);
  assert.equal(safe.probeOrigin,values.TRIAL_PUBLIC_HTTPS_ORIGIN);
  assert.equal(safe.databaseImage,JUNTO_DATABASE_IMAGE);
  assert.equal(safe.localObjects,true);
});

test('Junto never accepts wildcard, LAN, another tailnet address, plaintext, wrong port or mutable images',()=>{
  for(const host of ['0.0.0.0','::','127.0.0.1','192.168.0.200','100.125.216.47'])assert.throws(()=>validateTrial({...values,TRIAL_BIND_HOST:host}),/exact_junto_tailnet_origin_required/);
  for(const origin of [undefined,'https://junto.weaveops.top',`http://${JUNTO_TAILSCALE_IP}:18443`,`https://${JUNTO_TAILSCALE_IP}:18444`,`https://${JUNTO_TAILSCALE_IP}:18443/`,`https://${JUNTO_TAILSCALE_IP}:18443/path`,`https://user:synthetic@${JUNTO_TAILSCALE_IP}:18443`])assert.throws(()=>validateTrial({...values,TRIAL_PUBLIC_HTTPS_ORIGIN:origin}),/exact_junto_tailnet_origin_required/);
  for(const image of ['app:latest','app:reviewed','sha256:short'])assert.throws(()=>validateTrial({...values,TRIAL_IMAGE:image}),/pinned_junto_images_required/);
  assert.throws(()=>validateTrial({...values,TRIAL_DATABASE_IMAGE:undefined}),/pinned_junto_images_required/);
  for(const image of ['postgres:17-alpine','postgres:latest','sha256:'+'c'.repeat(64)])assert.throws(()=>validateTrial({...values,TRIAL_DATABASE_IMAGE:image}),/reviewed_database_image_required/);
  for(const patch of [{TRIAL_PROJECT:'zhixu-quote-trial-old'},{TRIAL_LOCAL_OBJECTS:'false'}])assert.throws(()=>validateTrial({...values,...patch}),/isolated_junto_stack_required/);
});

test('existing local and public profiles remain loopback-only; Junto public hostname is an exact allowlist entry',()=>{
  for(const profile of ['local','staging'])assert.throws(()=>validateTrial({...values,TRIAL_ACCESS_PROFILE:profile,...(profile==='local'?{TRIAL_PUBLIC_HTTPS_ORIGIN:undefined}:{TRIAL_PUBLIC_HTTPS_ORIGIN:'https://junto.weaveops.top'})}),/loopback_binding_required/);
  const publicValues={...values,TRIAL_ACCESS_PROFILE:'staging',TRIAL_BIND_HOST:'127.0.0.1',TRIAL_PUBLIC_HTTPS_ORIGIN:'https://junto.weaveops.top'};
  assert.equal(validateTrial(publicValues).browserOrigin,'https://junto.weaveops.top');
  assert.equal(validateTrial(publicValues).probeOrigin,values.TRIAL_HTTPS_ORIGIN);
  assert.equal(validateTrial({...publicValues,TRIAL_ACCESS_PROFILE:'local',TRIAL_PUBLIC_HTTPS_ORIGIN:undefined}).probeOrigin,values.TRIAL_HTTPS_ORIGIN);
  for(const origin of ['https://junto.weaveops.top/','https://JUNTO.weaveops.top','http://junto.weaveops.top','https://junto.weaveops.top:443','https://junto.weaveops.top/path','https://junto.weaveops.top?x=1','https://other.weaveops.top'])assert.throws(()=>validateTrial({...publicValues,TRIAL_PUBLIC_HTTPS_ORIGIN:origin}),/exact_staging_origin_required/);
});

test('actual five-service Compose accepts only the reviewed binding/images and rejects inherited drift without creating containers',()=>{
  const folder=mkdtempSync(join(tmpdir(),'junto-compose-')),config=join(folder,'synthetic.conf');
  const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('TRIAL_'))delete env[key];
  const model=(extra={})=>{
    writeFileSync(config,Object.entries(values).map(([k,v])=>`${k}=${v}`).join('\n'));
    return JSON.parse(execFileSync('docker',['compose','--env-file',config,'-f','ops/quote-trial/compose.yml','-f','ops/quote-trial/local-objects.compose.yml','-p',values.TRIAL_PROJECT,'config','--format','json'],{env:{...env,...extra},encoding:'utf8',timeout:10000,stdio:['ignore','pipe','pipe']}));
  };
  try{
    const safe=validateTrial(values),m=model();validateComposeTarget(m,safe);
    assert.equal(Object.keys(m.services).length,5);
    assert.equal(m.services.database.image,JUNTO_DATABASE_IMAGE);
    assert.equal(m.services.gateway.ports[0].host_ip,JUNTO_TAILSCALE_IP);
    assert.equal(m.services.database.ports,undefined);assert.equal(m.services.objects.ports,undefined);assert.equal(m.services.app.ports,undefined);
    assert.equal(m.networks.default.internal,true);
    assert.equal(m.services.app.environment.NODE_EXTRA_CA_CERTS,'/run/tls/ca.pem');
    for(const mutate of [m=>m.services.gateway.ports[0].host_ip='0.0.0.0',m=>m.services.database.image='postgres:16-alpine',m=>m.services.app.image='app:latest',m=>m.services.app.environment.ZHIXU_ALLOWED_ORIGINS='https://staging.weaveops.top',m=>m.services.app.environment.NODE_TLS_REJECT_UNAUTHORIZED='0',m=>m.services.objects.image='minio:latest',m=>m.services.database.ports=[{published:'5432'}],m=>m.volumes.data.external=true]){
      const broken=structuredClone(m);mutate(broken);assert.throws(()=>validateComposeTarget(broken,safe));
    }
    for(const extra of [{TRIAL_BIND_HOST:'0.0.0.0'},{TRIAL_DATABASE_IMAGE:'postgres:17-alpine'},{TRIAL_PUBLIC_HTTPS_ORIGIN:'https://other.invalid'}])assert.throws(()=>validateComposeTarget(model(extra),safe));
  }finally{
    assert.ok(resolve(folder).startsWith(resolve(tmpdir())+sep));rmSync(folder,{recursive:true});
  }
});
