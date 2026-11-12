#!/usr/bin/env bash
# Send a test script (a file, or stdin) to the live driver.
curl -s -X POST --data-binary @"${1:--}" http://127.0.0.1:9339/run
