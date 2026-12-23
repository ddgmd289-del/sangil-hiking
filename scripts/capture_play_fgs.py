"""Record the actual registered AAB on a clean Android emulator using simulated GPS."""
import re
import subprocess as sp
import time
import xml.etree.ElementTree as ET
from pathlib import Path

OUT=Path('evidence')
OUT.mkdir(exist_ok=True)
PKG='kr.sangil.myhiking'
ACT=PKG+'/.MainActivity'
def adb(*args, timeout=35):
    return sp.check_output(['adb', *args], timeout=timeout)
def sh(*args):
    return adb('shell',*args).decode(errors='replace')
def screen(name):
    (OUT/f'{name}.png').write_bytes(adb('exec-out','screencap','-p'))
def nodes(label):
    sh('uiautomator','dump','/sdcard/sangil-ui.xml')
    data=adb('exec-out','cat','/sdcard/sangil-ui.xml')
    (OUT/f'{label}.xml').write_bytes(data)
    return list(ET.fromstring(data).iter('node'))
def find_tap(label, texts, retries=4):
    for n in range(retries):
        for x in nodes(f'{label}-{n}'):
            a=x.attrib
            val=(a.get('text','')+' '+a.get('content-desc','')+' '+a.get('resource-id',''))
            if any(s in val for s in texts) and a.get('enabled')!='false':
                b=[int(v) for v in re.findall(r'\d+',a.get('bounds',''))]
                if len(b)==4 and b[2]>b[0] and b[3]>b[1]:
                    sh('input','tap',str((b[0]+b[2])//2),str((b[1]+b[3])//2))
                    return
        time.sleep(2)
    screen(f'{label}-not-found')
    raise RuntimeError(f'Could not find actual UI control: {label}')
def gps(n):
    # Synthetic coordinates on emulator only; no user location or personal data.
    adb('emu','geo','fix',f'{127.00000+n*0.00008:.6f}','37.500000','40')
def service_snapshot(name):
    data=sh('dumpsys','activity','services',PKG)
    (OUT/f'{name}.txt').write_text(data)
    return data
GPS_ACTIVE='TrackingService'
sh('am','start','-n',ACT)
gps(0)
time.sleep(8)
screen('01-home')
nodes('initial')
# screenrecord is real Android display, no generated or edited app UI.
rec=sp.Popen(['adb','shell','screenrecord','--time-limit','120','--bit-rate','3500000','/sdcard/sangil-fgs.mp4'])
try:
    time.sleep(2)
    try:
        find_tap('start',['운동 시작'])
    except RuntimeError:
        sh('input','swipe','350','850','350','420','300')
        find_tap('start-scrolled',['운동 시작'])
    time.sleep(4)
    active=service_snapshot('02-active-service')
    assert GPS_ACTIVE in active and ('isForeground=true' in active or 'foregroundId=101' in active), 'Native tracking foreground service not running'
    for i in range(1,6):
        gps(i);time.sleep(4)
    screen('03-foreground-trip')
    sh('input','keyevent','KEYCODE_HOME')
    time.sleep(2)
    for i in range(6,9):
        gps(i);time.sleep(4)
    active=service_snapshot('04-background-service')
    assert GPS_ACTIVE in active and ('isForeground=true' in active or 'foregroundId=101' in active), 'Native tracking service did not survive home transition'
    sh('cmd','statusbar','expand-notifications')
    time.sleep(3)
    screen('05-tracking-notification')
    notif=' '.join(n.attrib.get('text','')+' '+n.attrib.get('content-desc','') for n in nodes('notification'))
    assert '산행 위치 기록 중' in notif, 'Tracking notification text not visible'
    find_tap('open-notification',['산행 위치 기록 중'])
    time.sleep(5)
    gps(9);time.sleep(4)
    screen('06-return-to-app')
    find_tap('finish',['산행 종료','걷기 종료','달리기 종료','운동 종료'])
    time.sleep(1)
    # WebView confirm is displayed as a native Android dialog.
    find_tap('confirm',['android:id/button1','확인','OK'])
    time.sleep(5)
    screen('07-finished')
    done=service_snapshot('08-service-stopped')
    assert GPS_ACTIVE not in done or ('isForeground=true' not in done and 'foregroundId=101' not in done), 'Foreground location service still active after finish'
    (OUT/'PASS.txt').write_text('Real emulator UI: user starts workout, foreground service runs, service persists while app is backgrounded, system tracking notification visible, user returns and ends workout, foreground service stops. Simulated GPS only; not a physical phone accuracy test.\n')
finally:
    try:
        sh('pkill','-INT','screenrecord')
    except Exception:
        pass
    try:
        rec.wait(timeout=20)
    except sp.TimeoutExpired:
        rec.terminate()
    time.sleep(2)
    try:
        adb('pull','/sdcard/sangil-fgs.mp4',str(OUT/'SANGIL_715_location_FGS_demo.mp4'),timeout=60)
    except Exception as exc:
        print('screen recording unavailable:',exc)
