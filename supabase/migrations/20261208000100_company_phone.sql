-- Company phone for calls and text messages (WhatsApp keeps its own number).
update public.site_settings
set phone = '+1 (917) 475-5014', updated_at = now()
where id = true;
