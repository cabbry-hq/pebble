#!/usr/bin/env python3
"""A plain GTK window to type into and to click through the overlay onto.

    testbox.py 3|4

A text view fills the window; a button at its top prints `clicked x y` on stdout
whenever it's pressed, so the overlay test can tell whether a click reached it.
"""
import sys

import gi

ver = sys.argv[1] if len(sys.argv) > 1 else "3"
gi.require_version("Gtk", "3.0" if ver == "3" else "4.0")
from gi.repository import Gtk  # noqa: E402


def clicked(_btn):
    print("clicked", flush=True)


def build(win):
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
    btn = Gtk.Button(label="Target button")
    btn.connect("clicked", clicked)
    view = Gtk.TextView()
    view.get_buffer().set_text("")
    if ver == "3":
        box.pack_start(btn, False, False, 0)
        box.pack_start(view, True, True, 0)
        win.add(box)
    else:
        view.set_vexpand(True)
        box.append(btn)
        box.append(view)
        win.set_child(box)
    view.grab_focus()


if ver == "3":
    win = Gtk.Window(title=f"testbox gtk{ver}")
    win.set_default_size(640, 400)
    win.connect("destroy", Gtk.main_quit)
    build(win)
    win.show_all()
    Gtk.main()
else:
    app = Gtk.Application(application_id=f"dev.pebble.testbox{ver}")

    def activate(a):
        win = Gtk.ApplicationWindow(application=a, title=f"testbox gtk{ver}")
        win.set_default_size(640, 400)
        build(win)
        win.present()

    app.connect("activate", activate)
    app.run([])
