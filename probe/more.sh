#!/bin/bash
# The foot of a task and the keyboard over the bar, with the system's own keyboard.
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
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural
adb shell settings put secure show_ime_with_hard_keyboard 1
adb install -r out/Zeno.apk
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 10
adb shell pm grant $P android.permission.POST_NOTIFICATIONS 2>/dev/null
adb shell dumpsys input_method | grep -q "mInputShown=true" && { adb shell input keyevent 4; sleep 2; }
tap try-demo; sleep 7
tap page-tasks-open; sleep 2; shot 03-tasks
tap "Fix the flaky login test" || tap "修复不稳定的登录测试"; sleep 2.5; down; shot foot-task
tap task-composer; sleep 2.5; shot task-keyboard; adb shell input keyevent 4; sleep 1.5; adb shell input keyevent 4; sleep 1.5; shot 04-tasks-again
tap page-chat-open; sleep 1.5; shot 05-chat
adb shell screenrecord --bit-rate 12000000 --time-limit 9 /sdcard/kb.mp4 & REC=$!; sleep 1.5
tap composer; sleep 3; shot 06-keyboard; adb shell input keyevent 4; sleep 2; shot 07-keyboard-gone
wait $REC; adb pull /sdcard/kb.mp4 shots/kb.mp4 > /dev/null
echo "ime: $(adb shell dumpsys window InputMethod | grep -m1 -o 'frame=\[[^ ]*')"; echo done
