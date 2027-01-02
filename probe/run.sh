#!/bin/bash
# Installs the released app, opens its demo, installs the test build over it, and walks the phone pages.
mkdir -p shots; exec > >(tee shots/log.txt) 2>&1
P=com.eggfine.zeno
dump() { for _ in 1 2 3 4 5; do timeout 25 adb shell uiautomator dump /sdcard/d.xml > /dev/null 2>&1 < /dev/null && adb exec-out cat /sdcard/d.xml > shots/d.xml < /dev/null && [ -s shots/d.xml ] && return; sleep 1; done; echo "no dump"; }
find_() { python3 - "$1" <<'PY'
import re,sys
s=open('shots/d.xml',encoding='utf8').read(); w=sys.argv[1]
for m in re.finditer(r'<node [^>]*>',s):
    n=m.group(0); g=lambda k:(re.search(' '+k+r'="([^"]*)"',n) or [0,''])[1]
    if g('resource-id').split('/')[-1]==w or g('text')==w or (w.startswith('~') and re.search(w[1:],g('content-desc')+' '+g('text'))):
        a=list(map(int,re.findall(r'\d+',g('bounds'))))
        if a[2]>a[0] and a[3]>a[1]: print((a[0]+a[2])//2,(a[1]+a[3])//2); break
PY
}
tap() { local at; for _ in 1 2 3; do dump; at=$(find_ aerr_close); [ -n "$at" ] && { echo "closed a system dialog"; adb shell input tap $at; sleep 2; continue; }; at=$(find_ "$1"); [ -n "$at" ] && break; sleep 2; done; [ -n "$at" ] || { echo "MISSING $1"; shot "missing-$(echo "$1" | tr -dc a-zA-Z0-9)"; grep -o -E '(resource-id|text|content-desc)="[^"]+"' shots/d.xml | sort -u | head -60 | tr '\n' ' '; echo; return 1; }; echo "tap $1 at $at"; adb shell input tap $at; sleep "${2:-2.5}"; }
shot() { adb exec-out screencap -p > "shots/$1.png"; }
up() { adb shell input swipe 540 1700 540 700 400; sleep 1.5; }
back() { adb shell input keyevent 4; sleep 2; }
open_() { adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; sleep "${1:-10}"; }
ver() { echo "$1 $(adb shell dumpsys package $P | grep -m1 -o 'versionCode=[0-9]*') $(adb shell dumpsys package $P | grep -m1 -o 'versionName=.*')"; }
adb shell settings put system screen_off_timeout 1800000; adb shell settings put global hide_error_dialogs 1
adb shell cmd uimode night $NIGHT; adb shell cmd locale set-app-locales $P --locales zh-CN
adb root > /dev/null; sleep 3; adb wait-for-device; adb shell "setprop persist.sys.locale zh-CN; stop; start"; sleep 25; adb wait-for-device
for _ in $(seq 40); do [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && adb shell pm path android > /dev/null 2>&1 && break; sleep 2; done; sleep 10
adb install before.apk || exit 1; ver released
adb shell pm grant $P android.permission.POST_NOTIFICATIONS
open_ 14; back; shot 00-released-signin; tap login-lang-zh; tap try-demo 6; shot 01-released-today
adb shell am force-stop $P
adb install -r after/zeno-android.apk && echo "INSTALLED OVER"; ver test
adb logcat -c; open_ 12; shot 10-today; up; shot 11-today-down
dump; [ -n "$(find_ try-demo)" ] && { echo "SIGNED OUT AFTER THE UPDATE"; back; tap login-lang-zh; tap try-demo 6; }
tap page-tasks-open; shot 20-tasks; tap task-row; shot 21-task; up; shot 22-task-down; back; shot 23-tasks-after-back
tap page-chat-open; shot 30-chat; tap composer; adb shell input text hello; sleep 2; shot 31-chat-typed; back; sleep 1; shot 32-chat-keyboard-down
tap page-team-open; shot 40-settings; up; shot 41-settings-down; tap settings-section-version; shot 42-version; back
tap page-today-open; tap today-prs; shot 50-prs; tap pr-row-acme-mobile-8625; shot 51-pr; up; shot 52-pr-down; back; back
adb shell input swipe 950 1300 130 1300 250; sleep 2; shot 60-swiped
adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 1; sleep 4; shot 70-side; adb shell settings put system user_rotation 0; sleep 3; shot 71-upright
echo "pid $(adb shell pidof $P)"; ver end
adb logcat -d | grep -E "FATAL EXCEPTION|E AndroidRuntime|ANR in|signal [0-9]+ \(SIG|$P.*(crash|died)|panicked" | head -40 > shots/crashes.txt; echo "crash lines: $(wc -l < shots/crashes.txt)"
adb logcat -d | grep -iE "nsh|$P" | tail -150 > shots/logcat.txt
