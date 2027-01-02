#!/bin/sh
set -eu
umask 077
cd /tmp
echo "Starting probe controls"
id
test "$(id -u)" = 3000
test "$(id -g)" = 2001
grep -E '^(NoNewPrivs|Seccomp|CapEff):' /proc/self/status

# A one-second mono PCM WAVE header and 8,000 silent 16-bit samples.
media=/tmp/selected.wav
echo 'UklGRqQ+AABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YYA+AAA=' | base64 -d > "$media"
dd if=/dev/zero bs=16000 count=1 >> "$media" 2>/dev/null
echo sibling > sibling

restricted() {
    /usr/local/bin/kura-library-manager restricted-probe "$media" "$@"
}

denied() {
    label=$1
    shift
    if restricted "$@" > result 2> error; then
        echo "FAIL $label unexpectedly succeeded"
        exit 1
    else
        code=$?
    fi
    # Reject launcher, loader, timeout and unrelated command failures.
    if [ "$code" != 1 ] || ! grep -Fq 'Permission denied' error; then
        echo "FAIL $label exit=$code"
        cat error
        exit 1
    fi
    echo "PASS $label denied"
}

/usr/bin/mediainfo --Output=JSON -- "$media" > control.json
grep -Eq '"SamplingRate"[[:space:]]*:[[:space:]]*"8000"' control.json
restricted /usr/bin/mediainfo --Output=JSON -- "$media" > restricted.json
cmp control.json restricted.json
echo "PASS MediaInfo identical 8000 Hz"

/bin/cat /tmp/sibling > readback
cmp sibling readback
denied sibling-read /bin/cat /tmp/sibling
denied write /bin/cp "$media" /tmp/written
test ! -e /tmp/written
/bin/cp "$media" /tmp/written
cmp "$media" /tmp/written
echo "PASS file controls"

# Both attempts use the same loopback endpoint. The denied connect must
# leave the listener available to deliver the marker to the control.
set -- /usr/bin/nc -n -l -s 127.0.0.1 -p 18099 -w 10
denied tcp-bind "$@"
echo ready > marker
"$@" < marker > /dev/null &
listener=$!
sleep 1
netstat -lnt | grep -Eq '127[.]0[.]0[.]1:18099[[:space:]].*LISTEN'
denied tcp-connect /usr/bin/nc -n -v -w 3 127.0.0.1 18099
/usr/bin/nc -n -v -w 3 127.0.0.1 18099 </dev/null > received
cmp marker received
wait "$listener"
echo "PASS loopback bind and connect controls"
echo "PASS complete"
