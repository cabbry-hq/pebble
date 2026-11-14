#!/usr/bin/env python3
"""Prints an app's accessibility tree (role, name, states that matter), for when the probe finds nothing.
    dump.py APPNAME [DEPTH]"""
import sys

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi  # noqa: E402

S = Atspi.StateType
want, depth = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 12


def walk(o, d):
    if d > depth:
        return
    try:
        st = o.get_state_set()
        flags = [n for n, s in (("F", S.FOCUSED), ("E", S.EDITABLE), ("S", S.SHOWING), ("A", S.ACTIVE)) if st.contains(s)]
        ifs = o.get_interfaces()
        print("  " * d + f"{o.get_role_name()} {o.get_name()!r} {''.join(flags)} {'T' if 'Text' in ifs else ''}")
        for i in range(min(o.get_child_count(), 60)):
            walk(o.get_child_at_index(i), d + 1)
    except Exception as e:  # noqa: BLE001
        print("  " * d + f"! {e}")


desk = Atspi.get_desktop(0)
for i in range(desk.get_child_count()):
    a = desk.get_child_at_index(i)
    print("app", a.get_name())
    if a.get_name() and want.lower() in a.get_name().lower():
        walk(a, 0)
