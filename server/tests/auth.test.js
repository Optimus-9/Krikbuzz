import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService } from '../src/services/authService.js';

function fixture() {
  const users = [];
  const User = {
    async create(data) {
      if (users.some(u=>u.email===data.email)) throw Object.assign(new Error('duplicate'),{code:11000});
      const row={...data,_id:String(users.length+1).padStart(24,'0')}; users.push(row); return row;
    },
    findOne({email}) {
      const promise=Promise.resolve(users.find(u=>u.email===email)||null);
      promise.select=()=>promise; return promise;
    },
    async findById(id) { return users.find(u=>u._id===id)||null; },
  };
  return { auth:createAuthService({User,secret:'test-only-random-like-secret-not-for-production-12345'}), users };
}
function middleware(fn, req) {
  return new Promise((resolve,reject)=>{
    let status=200;
    const res={status(code){status=code;return this;},json(body){resolve({status,body});}};
    Promise.resolve(fn(req,res,err=>err?reject(err):resolve({status,req}))).catch(reject);
  });
}

test('signup normalizes email, hashes password, ignores client role and prevents duplicates', async()=>{
  const {auth,users}=fixture();
  const body={email:' TEST@example.com ',password:'sample-password-123',name:'Test fan',role:'admin'};
  const result=await auth.signup(body);
  assert.equal(result.user.role,'fan'); assert.equal(result.user.email,'test@example.com');
  assert.ok(result.token); assert.notEqual(users[0].passwordHash,body.password); assert.ok(!('passwordHash' in result.user));
  await assert.rejects(auth.signup(body),{status:409});
  await assert.rejects(auth.signup({...body,password:'short'}),{status:400});
});

test('login, invalid password, bearer validation and admin role enforcement', async()=>{
  const {auth,users}=fixture();
  await auth.signup({email:'fan@example.com',password:'test-password',name:'Fan'});
  const {token}=await auth.login({email:'fan@example.com',password:'test-password'});
  await assert.rejects(auth.login({email:'fan@example.com',password:'wrong-password'}),{status:401});
  await assert.rejects(auth.login({email:'unknown@example.com',password:'wrong-password'}),{status:401});
  assert.equal((await middleware(auth.requireAuth,{headers:{}})).status,401);
  assert.equal((await middleware(auth.requireAuth,{headers:{authorization:'Bearer '+token+'x'}})).status,401);
  const req={headers:{authorization:'Bearer '+token}};
  assert.equal((await middleware(auth.requireAuth,req)).status,200);
  assert.equal((await middleware(auth.requireAdmin,req)).status,403);
  await assert.rejects(auth.seedAdmin('fan@example.com','test-password'));
  await auth.seedAdmin('admin@example.com','private-test-password');
  const admin=await auth.login({email:'admin@example.com',password:'private-test-password'});
  const adminReq={headers:{authorization:'Bearer '+admin.token}};
  await middleware(auth.requireAuth,adminReq);
  assert.equal((await middleware(auth.requireAdmin,adminReq)).status,200);
  // Role changes are enforced from the database even with the existing token.
  users[1].role='fan'; await middleware(auth.requireAuth,adminReq);
  assert.equal((await middleware(auth.requireAdmin,adminReq)).status,403);
});
