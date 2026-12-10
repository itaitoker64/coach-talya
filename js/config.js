// Supabase project. The anon (publishable) key is meant to be public: Row Level Security in the
// database decides what each logged-in user can read and write.
// With an empty key the app runs in local mode (data in this browser only) — used by the tests.
export const SUPABASE_URL = 'https://gbdnoyacyaujjsvoeszh.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_O4KXbyguTmqqld3uv8RgxQ_US8lFtsr';

// Real body photos only once accounts and private photo storage are switched on and checked
// (Supabase key above + all migrations run). Until then the app asks for test images.
export const REAL_PHOTOS_OK = false;
