// Supabase project. The anon (publishable) key is meant to be public: Row Level Security in the
// database decides what each logged-in user can read and write.
// With an empty key the app runs in local mode (data in this browser only) — used by the tests.
export const SUPABASE_URL = 'https://gbdnoyacyaujjsvoeszh.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_O4KXbyguTmqqld3uv8RgxQ_US8lFtsr';

// Real body photos: on since 2026-12-10, after accounts and the private photo storage were checked on the
// live project (supabase/checks/photo_privacy.sql). The analysis sends the photos to Gemini; the user chose the
// free tier knowingly (on it Google may use them to improve its products). false = the app asks for test images.
export const REAL_PHOTOS_OK = true;
