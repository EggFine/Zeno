#!/bin/bash
# Opens pages from the tabs and goes back, the system's animations slowed down, and records the screen.
mkdir -p shots; exec > >(tee shots/log.txt) 2>&1
P=com.eggfine.zeno
dump() { for _ in 1 2 3 4; do timeout 25 adb shell uiautomator dump /sdcard/d.xml > /dev/null 2>&1 && adb exec-out cat /sdcard/d.xml > shots/d.xml && [ -s shots/d.xml ] && return; sleep 1; done; echo "no dump"; }
find_() { python3 - "$1" <<'PY'
import re,sys
s=open('shots/d.xml',encoding='utf8').read()
for m in re.finditer(r'<node [^>]*>',s):
    n=m.group(0); g=lambda k:(re.search(k+r'="([^"]*)"',n) or [0,''])[1]
    if g('resource-id').split('/')[-1]==sys.argv[1] or g('text')==sys.argv[1] or g('content-desc')==sys.argv[1]:
        a=list(map(int,re.findall(r'\d+',g('bounds')))); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
PY
}
at() { dump; find_ "$1"; }
tap() { local p; p=$(at "$1"); [ -n "$p" ] || { echo "MISSING $1"; return 1; }; adb shell input tap $p; }
shot() { adb exec-out screencap -p > "shots/$1.png"; }
speed() { for k in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $k $1; done; }
down() { for _ in 1 2 3 4 5 6; do adb shell input swipe 540 1700 540 500 120; done; sleep 1; }

speed 1
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural
adb shell settings put system screen_off_timeout 1800000
adb install -r out/Zeno.apk
adb shell cmd locale set-app-locales $P --locales zh-CN
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 10
adb shell pm grant $P android.permission.POST_NOTIFICATIONS 2>/dev/null
# the sign-in page opens the keyboard over the demo button: put it away first
adb shell dumpsys input_method | grep -q "mInputShown=true" && { adb shell input keyevent 4; sleep 2; }; shot 00-login
tap try-demo; sleep 7; dump; [ -n "$(find_ page-today-open)" ] || { adb shell input keyevent 4; sleep 2; }
shot 01-today
# an open and a back, each slowed eight times, in one recording
M=$(at doing-T-0116); [ -n "$M" ] || M=$(at today-search); S=$(at page-team-open); echo "opens at $M"
speed 8
adb shell screenrecord --bit-rate 12000000 --time-limit 24 /sdcard/open.mp4 & REC=$!; sleep 2
adb shell input tap $M; sleep 7; adb shell input keyevent 4; sleep 7
wait $REC; adb pull /sdcard/open.mp4 shots/open.mp4 > /dev/null
speed 1; sleep 1; shot 02-back
# the foot of each page opened
for id in today-search today-prs today-reports machine-studio; do
  dump; p=$(find_ $id); [ -n "$p" ] || { adb shell input swipe 540 1600 540 500 200; sleep 1; p=$(at $id); }
  [ -n "$p" ] || { echo "MISSING $id"; continue; }
  adb shell input tap $p; sleep 2; down; shot "foot-$id"; adb shell input keyevent 4; sleep 1.5
done
tap page-team-open; sleep 1.5; tap settings-section-claude; sleep 2; down; shot foot-settings; adb shell input keyevent 4; sleep 1.5
tap page-tasks-open; sleep 2; shot 03-tasks; adb shell input tap 400 900; sleep 2.5; down; shot foot-task; adb shell input keyevent 4; sleep 1.5
tap page-chat-open; sleep 1.5; tap composer; sleep 2.5; shot 04-keyboard; adb shell input keyevent 4; sleep 1.5; shot 05-keyboard-gone
adb logcat -d | grep -i -E "$P|nsh" | grep -i -E "error|exception|fatal" | tail -10
echo done
