#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
javac --release 11 -encoding UTF-8 -d "$work" src/tr/academic/os/{Purchase,Release,ReminderTime}.java test/{Purchase,Release,ReminderTime}Test.java
java -ea -cp "$work" tr.academic.os.PurchaseTest
java -ea -cp "$work" tr.academic.os.ReleaseTest
java -ea -cp "$work" tr.academic.os.ReminderTimeTest
