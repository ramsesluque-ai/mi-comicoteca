select cron.schedule('mc-cover-queue','30 seconds','select public.mc_run_cover_jobs()');
