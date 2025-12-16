import { NextRequest, NextResponse } from 'next/server';
import { supabase, Tables, handleDatabaseError } from '@/lib/database';
import { getUserById, verifyToken } from '@/lib/auth';

// 将名称转为 code 的简单工具：
// - 保留字母数字
// - 去掉空白
// - 转为小写
// （对于纯中文名称，将返回空字符串，届时会要求前端显式提供拼音 code）
function generateRegionCodeFromName(name: string): string {
  const ascii = name.replace(/\s+/g, '');
  const lettersAndDigits = ascii.replace(/[^a-zA-Z0-9]/g, '');
  return lettersAndDigits.toLowerCase();
}

// 获取方言点列表（所有用户可用）
export async function GET() {
  try {
    const { data, error } = await supabase
      .from(Tables.DIALECT_REGIONS)
      .select('id, code, name, description, sort_order, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: false })
      .order('name', { ascending: true });

    if (error) {
      console.error('Fetch dialect regions error:', error);
      return NextResponse.json(
        { error: handleDatabaseError(error) },
        { status: 500 }
      );
    }

    return NextResponse.json({ regions: data || [] });
  } catch (error) {
    console.error('Regions GET API error:', error);
    return NextResponse.json(
      { error: '获取方言点列表时发生错误' },
      { status: 500 }
    );
  }
}

// 新增方言点（仅 moderator / admin）
export async function POST(request: NextRequest) {
  try {
    const authorization = request.headers.get('authorization');

    if (!authorization || !authorization.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: '未提供认证令牌' },
        { status: 401 }
      );
    }

    const token = authorization.split(' ')[1];
    const payload = verifyToken(token);

    if (!payload) {
      return NextResponse.json(
        { error: '无效的令牌' },
        { status: 401 }
      );
    }

    const user = await getUserById(payload.userId);

    if (!user) {
      return NextResponse.json(
        { error: '用户不存在' },
        { status: 404 }
      );
    }

    if (user.role !== 'moderator' && user.role !== 'admin') {
      return NextResponse.json(
        { error: '没有权限新增方言点' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const name: string = (body.name || '').trim();
    const rawCode: string = (body.code || '').trim();
    const description: string | undefined = body.description;

    if (!name) {
      return NextResponse.json(
        { error: '方言点名称不能为空' },
        { status: 400 }
      );
    }

    // 如果没有显式传入 code，则根据名称生成一个「拼音风格」code（仅限字母数字）
    let regionCode = rawCode || generateRegionCodeFromName(name);

    if (!regionCode) {
      return NextResponse.json(
        { error: '请提供方言点代码（普通话拼音，如 "foshan"）' },
        { status: 400 }
      );
    }

    // 统一规范：小写
    regionCode = regionCode.toLowerCase();

    // 检查是否已存在相同 code 或 name
    const { data: existing, error: existingError } = await supabase
      .from(Tables.DIALECT_REGIONS)
      .select('id, code, name, is_active')
      .or(`code.eq.${regionCode},name.eq.${name}`)
      .maybeSingle();

    if (existingError && existingError.code !== 'PGRST116') {
      // PGRST116 表示未找到单行记录，不视为错误
      console.error('Check dialect region exists error:', existingError);
      return NextResponse.json(
        { error: handleDatabaseError(existingError) },
        { status: 500 }
      );
    }

    if (existing) {
      // 已存在则直接返回该记录
      return NextResponse.json({ region: existing });
    }

    const { data, error } = await supabase
      .from(Tables.DIALECT_REGIONS)
      .insert([{
        code: regionCode,
        name,
        description,
        created_by: user.id
      }])
      .select('id, code, name, description, sort_order, is_active')
      .single();

    if (error) {
      console.error('Insert dialect region error:', error);
      return NextResponse.json(
        { error: handleDatabaseError(error) },
        { status: 500 }
      );
    }

    return NextResponse.json({ region: data });
  } catch (error) {
    console.error('Regions POST API error:', error);
    return NextResponse.json(
      { error: '新增方言点时发生错误' },
      { status: 500 }
    );
  }
}


