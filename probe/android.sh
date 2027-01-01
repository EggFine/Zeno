#!/bin/bash
# Drives the installed app with the system's own touch input and says which tab is selected after each step.
mkdir -p shots; exec > >(tee shots/log.txt) 2>&1
P=com.eggfine.zeno
dump() { for _ in 1 2 3 4 5 6; do timeout 25 adb shell uiautomator dump /sdcard/d.xml > /dev/null 2>&1 && adb exec-out cat /sdcard/d.xml > shots/d.xml && [ -s shots/d.xml ] && return; sleep 1; done; echo "no dump"; }
find_() { python3 - "$1" <<'PY'
import re,sys
s=open('shots/d.xml',encoding='utf8').read()
for m in re.finditer(r'<node [^>]*>',s):
    n=m.group(0); g=lambda k:(re.search(k+r'="([^"]*)"',n) or [0,''])[1]
    if g('resource-id').split('/')[-1]==sys.argv[1] or g('text')==sys.argv[1]:
        a=list(map(int,re.findall(r'\d+',g('bounds')))); print((a[0]+a[2])//2,(a[1]+a[3])//2,g('selected')); break
PY
}
tap() { dump; local at; at=$(find_ "$1"); [ -n "$at" ] || { echo "MISSING $1"; return 1; }; adb shell input tap ${at% *}; }
tab() { dump; local on=none t at; for t in today chat tasks team; do at=$(find_ page-$t-open); case "$at" in *true) on=$t;; "") on="no-tabs";; esac; done; echo "$on"; }
shot() { adb exec-out screencap -p > "shots/$1.png"; }
check() { local got; got=$(tab); [ "$got" = "$2" ] && echo "ok   $1: $got" || { echo "FAIL $1: $got, not $2"; shot "fail-$(echo "$1" | tr ' ' -)"; FAILED=1; }; }
left() { adb shell input swipe 500 ${1:-550} 60 ${1:-550} ${2:-450}; sleep 1.2; }
right() { adb shell input swipe 60 ${1:-550} 500 ${1:-550} ${2:-450}; sleep 1.2; }
record() { adb shell screenrecord --bit-rate 8000000 --time-limit "$2" /sdcard/$1.mp4 & REC=$!; sleep 1.5; }
saved() { wait $REC; adb pull /sdcard/$1.mp4 shots/$1.mp4 > /dev/null; }

adb shell settings put global window_animation_scale 1; adb shell settings put global transition_animation_scale 1; adb shell settings put global animator_duration_scale 1
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural
adb shell settings put system screen_off_timeout 1800000
# a quarter of the pixels, the same size in dp: the emulator draws in software, and a swipe of a few frames has no speed
adb shell wm size 540x1170; adb shell wm density 220; sleep 3
adb install -r out/Zeno.apk
adb shell cmd locale set-app-locales $P --locales zh-CN
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 12
adb shell pm grant $P android.permission.POST_NOTIFICATIONS 2>/dev/null
shot 00-login
# the sign-in page opens the keyboard over the demo button: put it away first
adb shell dumpsys input_method | grep -q "mInputShown=true" && { adb shell input keyevent 4; sleep 2; }; shot 00-login-2
tap try-demo; sleep 8; shot 01-today
dump; find_ page-today-open || { adb shell input keyevent 4; sleep 2; shot 01b; }
check "start" today

record swipe 25
left; left; left; right; right; right
saved swipe
check "three left, three right" today
left; check "left once" chat; shot 02-chat
left; check "left twice" tasks; shot 03-tasks
left; check "left three times" team; shot 04-team
left; check "left at the last" team
right; check "right once" tasks
right; right; check "right to the first" today
right; check "right at the first" today

# half way, the finger still down
adb shell input motionevent DOWN 450 550; for x in 410 370 330 290 250 220; do adb shell input motionevent MOVE $x 550; done; sleep .6; shot 05-held
adb shell input motionevent MOVE 430 550; adb shell input motionevent MOVE 440 550; adb shell input motionevent UP 440 550; sleep 1; check "dragged and taken back" today

record bar 14
tap page-team-open; sleep 2; tap page-today-open; sleep 2; tap page-chat-open
saved bar; check "picked in the bar" chat

for t in today chat team; do tap page-$t-open; sleep 1.2; adb shell input swipe 270 750 280 250 250; sleep 1; adb shell input swipe 270 350 260 800 250; sleep 1; check "up and down on $t" $t; done

tap page-chat-open; sleep 1; tap composer; sleep 2; adb shell input text 12345; sleep 1; shot 06-keyboard; dump; echo "composer with the keyboard up at $(find_ composer); $(adb shell dumpsys window InputMethod | grep -m1 -o "frame=\[[^ ]*")"
left 350; sleep 1; check "swiped with the keyboard up" tasks; shot 07-after-keyboard
right 350; check "and back" chat; dump; grep -q 'text="12345"' shots/d.xml && echo "ok   the draft is kept" || echo "FAIL the draft"
adb shell input swipe 450 450 120 450 70; sleep 1.2; check "a flick" tasks; adb shell input swipe 450 450 120 450 70; sleep 1.2; check "another" team; adb shell input swipe 120 450 450 450 70; adb shell input swipe 120 450 450 450 70; sleep 2; check "two quick flicks back" chat; shot 08-flicks
adb shell input swipe 450 450 120 450 70; tap page-today-open; sleep 2; check "a tab picked after a flick" today; shot 09-after

tap page-tasks-open; sleep 3; dump; grep -o 'resource-id="[^"]*"' shots/d.xml | sort -u | tr '\n' ' '; echo
record task 16
tap "Weekly dependency audit"; sleep 2.5; shot 10-task
left; sleep .5; shot 11-task-swiped
adb shell input swipe 2 600 350 600 250
saved task; sleep 1; shot 12-back; check "a task opened, and back from the edge" tasks
adb shell input swipe 2 600 350 600 250; sleep 2; echo "after the edge gesture on a tab: $(adb shell dumpsys activity activities | grep -m1 -o 'topResumedActivity=.*')"
adb logcat -d | grep -i -E "$P|nsh" | grep -i -E "error|exception|fatal" | tail -20
which ffmpeg > /dev/null || sudo apt-get install -y -qq ffmpeg > /dev/null 2>&1
for v in swipe bar task; do [ -f shots/$v.mp4 ] && ffmpeg -loglevel error -i shots/$v.mp4 -vf "fps=15,scale=180:-1,tile=12x6" shots/$v-%02d.png; done
echo "done, failed=${FAILED:-0}"; exit ${FAILED:-0}
