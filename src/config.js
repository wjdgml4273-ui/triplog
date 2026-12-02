// 앱 전체 설정. 이름을 바꾸려면 여기와 index.html, public/manifest.webmanifest 세 곳을 고친다.
export const APP_NAME = 'Trip Log';

export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  googleMapsKey: import.meta.env.VITE_GOOGLE_MAPS_KEY || '',
};

// Supabase 주소와 키가 둘 다 있을 때만 실제 계정 모드, 아니면 이 기기에만 저장 (개발용)
export const MODE = env.supabaseUrl && env.supabaseAnonKey ? 'supabase' : 'local';

// 공개 범위 값. 지금은 private만 쓰고, 가족 앱 확장 때 family를 쓴다.
export const VISIBILITY = { PRIVATE: 'private', FAMILY: 'family' };

export const TRIP_STATUS = {
  explore: '탐색',
  plan: '계획',
  booked: '확정',
  done: '완료',
};
