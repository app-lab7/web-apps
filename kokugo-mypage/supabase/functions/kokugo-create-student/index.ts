import { createClient } from 'npm:@supabase/supabase-js@2.89.0';

const cors = {
  'Access-Control-Allow-Origin': 'https://app-lab7.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
function reply(status: number, message: string) {
  return Response.json({message}, {status, headers:cors});
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, {status:204, headers:cors});
  if (req.method !== 'POST') return reply(405,'POSTのみ利用できます。');
  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply(401,'ログインしてください。');
  const url = Deno.env.get('SUPABASE_URL')!;
  const caller = createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!, {
    global:{headers:{Authorization:authorization}},
    auth:{persistSession:false,autoRefreshToken:false}
  });
  const {data:{user}} = await caller.auth.getUser(authorization.slice(7));
  if (!user) return reply(401,'ログインしてください。');
  const {data:isTeacher} = await caller.rpc('kokugo_is_teacher');
  if (!isTeacher) return reply(403,'先生のみアカウントを発行できます。');

  const body = await req.json().catch(() => null);
  const {classId,memberId} = body ?? {};
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const password = body?.password;
  const label = typeof body?.label === 'string' ? body.label.trim() : '';
  if (!email || typeof password !== 'string' || password.length < 8 ||
      typeof classId !== 'string' || (memberId != null && typeof memberId !== 'string') ||
      (memberId == null && (!label || label.length > 60))) {
    return reply(400,'メールアドレス、表示名、8文字以上のパスワードを確認してください。');
  }
  const {data:owned} = await caller.from('kokugo_classes').select('id').eq('id',classId).eq('owner_id',user.id).maybeSingle();
  if (!owned) return reply(403,'担当クラスを確認してください。');
  if (memberId) {
    const {data:pending} = await caller.from('kokugo_members').select('id')
      .eq('id',memberId).eq('class_id',classId).is('student_id',null).maybeSingle();
    if (!pending) return reply(409,'この生徒はすでに登録済みか、一覧から削除されています。');
  }

  const admin = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth:{persistSession:false,autoRefreshToken:false}
  });
  const {data:created,error} = await admin.auth.admin.createUser({email,password,email_confirm:true});
  if (error || !created.user) {
    if (error?.code === 'email_exists' || error?.code === 'user_already_exists') {
      return reply(409,'このメールアドレスはすでに使われています。');
    }
    return reply(400,'アカウントを発行できませんでした。メールアドレスとパスワードを確認してください。');
  }
  const studentId = created.user.id;
  const write = memberId
    ? caller.from('kokugo_members').update({student_id:studentId})
        .eq('id',memberId).eq('class_id',classId).is('student_id',null)
    : caller.from('kokugo_members').insert({class_id:classId,label,student_id:studentId});
  const {error:writeError} = await write.select('id').single();
  if (writeError) {
    const {error:cleanupError} = await admin.auth.admin.deleteUser(studentId);
    if (cleanupError) console.error('Could not roll back student account creation',cleanupError.code);
    return reply(409,'生徒マイページを登録できませんでした。一覧を更新してください。');
  }
  return reply(200,'発行しました。生徒本人にログイン情報とマイページのリンクを渡してください。');
});
