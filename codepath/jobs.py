import os
from datetime import UTC,datetime,timedelta
from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy.orm import Session
from . import archive,catalog
from .db import apply_workbook,set_value,setting,writing,now
from .learning import profile

def start(engine):
    scheduler=BackgroundScheduler(timezone="UTC",job_defaults={"max_instances":1,"coalesce":True})
    def exports():
        with Session(engine) as db:
            if not profile(db)["github"]:return
            imported=setting(db,"github-import",{}).get("updated","")
            error=setting(db,"github-error",{}).get("at","")
        refresh=max(imported,error)<(datetime.now(UTC)-timedelta(hours=6)).isoformat()
        try:archive.process(engine,refresh=refresh)
        except RuntimeError:pass
    def update():
        with Session(engine) as db:
            updated=max(setting(db,"workbook",{}).get("updated",""),setting(db,"workbook-check",{}).get("at",""))
        if updated>(datetime.now(UTC)-timedelta(days=7)).isoformat():return
        try:
            catalog.refresh()
            with writing(engine) as db:apply_workbook(db);set_value(db,"workbook-check",{"at":now(),"ok":True})
        except (OSError,ValueError,KeyError,TypeError):
            with writing(engine) as db:set_value(db,"workbook-check",{"at":now(),"ok":False})
    scheduler.add_job(exports,"interval",seconds=30,next_run_time=datetime.now(UTC)+timedelta(seconds=3))
    scheduler.add_job(update,"interval",hours=1,next_run_time=datetime.now(UTC)+timedelta(seconds=5))
    scheduler.start()
    return scheduler
