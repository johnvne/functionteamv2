
import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://aorfdmniyqiroxnqvzen.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_nwjeToB96KhHR15XECVTjw_ZMsURQko';
const DECOMMISSIONED_PROJECT_REF = 'duqqsdyaqxaipewfgqdg';

const envUrl = import.meta.env.VITE_SUPABASE_URL;
const envKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const isDecommissionedEnv =
  typeof envUrl === 'string' && envUrl.includes(DECOMMISSIONED_PROJECT_REF);

const supabaseUrl = !isDecommissionedEnv && envUrl ? envUrl : DEFAULT_SUPABASE_URL;
const supabaseKey = !isDecommissionedEnv && envKey ? envKey : DEFAULT_SUPABASE_KEY;

export const normalizeStorageUrl = (url?: string | null): string => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.includes(`${DECOMMISSIONED_PROJECT_REF}.supabase.co`)) {
    return trimmed.replace(
      `https://${DECOMMISSIONED_PROJECT_REF}.supabase.co`,
      supabaseUrl.replace(/\/$/, '')
    );
  }
  return trimmed;
};

const client = createClient(supabaseUrl, supabaseKey);

export const supabase = {
  from: (table: string) => client.from(table),
  rpc: (fn: string, args: any) => client.rpc(fn, args),
  auth: {
    signInWithPassword: async ({ employeeCode, password }: { employeeCode: string, password: string }) => {
      try {
        const { data, error } = await client
          .from('users')
          .select('*')
          .eq('employee_id', employeeCode)
          .eq('password', password)
          .single();

        if (error || !data) {
          return { data: null, error: { message: 'Mã nhân viên hoặc mật khẩu không chính xác.' } };
        }

        const user = {
          id: data.id,
          employeeCode: data.employee_id,
          name: data.name,
          role: data.role ? data.role.toLowerCase() : 'user',
        };

        const session = {
          access_token: 'custom-session-token', 
          user: user
        };

        return { data: { user, session }, error: null };
      } catch (err) {
        return { data: null, error: { message: 'Lỗi kết nối server.' } };
      }
    },
    signOut: async () => {
      localStorage.removeItem('sb-session');
      return { error: null };
    },
    getSession: async () => {
      const stored = localStorage.getItem('sb-session');
      return { data: { session: stored ? JSON.parse(stored) : null }, error: null };
    },
    getUser: async () => {
        const stored = localStorage.getItem('sb-session');
        const session = stored ? JSON.parse(stored) : null;
        return { data: { user: session?.user || null }, error: null };
    }
  }
};
