// The private line between the extension and the Pebble app, over the session
// D-Bus. The extension answers at com.cabbry.Pebble.Shell; the app says Hello
// first, and from then on the extension answers that one app alone and sends
// what it hears to that app alone, never to the bus at large. Typed keys never
// leave GNOME Shell: only the box Pebble works in, the keys the Island keeps,
// and the Charge key.
//
// The check of who says Hello (the program's name) keeps out mistakes, not a
// determined program of the same user: see README.md.

import Gio from "gi://Gio";
import GLib from "gi://GLib";

export const NAME = "com.cabbry.Pebble.Shell";
const PATH = "/com/cabbry/Pebble/Shell";
const APP_PATH = "/com/cabbry/Pebble/App";
const APP_INTERFACE = "com.cabbry.Pebble.App";
/** Raised when either side changes what it sends; the app and the extension can be a version apart. */
export const PROTOCOL = 1;
/** The Pebble app's program, as its packages install it and as `cargo` builds it. */
const PROGRAMS = new Set(["Pebble", "pebble", "pebble-desktop"]);

const XML = `<node>
  <interface name="${NAME}">
    <method name="Hello"><arg type="u" direction="in" name="protocol"/><arg type="u" direction="out" name="protocol"/></method>
    <method name="SetLevel"><arg type="s" direction="in" name="level"/><arg type="y" direction="in" name="count"/><arg type="t" direction="in" name="field"/></method>
    <method name="SetCharge"><arg type="s" direction="in" name="key"/><arg type="as" direction="in" name="off"/></method>
    <method name="StartCompose"/>
    <method name="FinishCompose"><arg type="s" direction="out" name="text"/></method>
    <method name="Replace"><arg type="s" direction="in" name="edit"/><arg type="s" direction="out" name="error"/></method>
    <method name="Capture"><arg type="i" direction="in" name="limit"/><arg type="s" direction="out" name="target"/></method>
    <method name="Apply"><arg type="t" direction="in" name="id"/><arg type="s" direction="in" name="text"/><arg type="b" direction="in" name="insert"/><arg type="s" direction="out" name="error"/></method>
    <method name="Type"><arg type="s" direction="in" name="text"/><arg type="s" direction="out" name="error"/></method>
    <method name="PassKey"><arg type="s" direction="in" name="key"/></method>
    <method name="Copy"><arg type="s" direction="in" name="text"/></method>
    <method name="FocusIsland"><arg type="b" direction="out" name="done"/></method>
    <method name="ReleaseIsland"><arg type="b" direction="in" name="back"/></method>
    <method name="Box"><arg type="s" direction="out" name="box"/></method>
    <method name="Covers"><arg type="s" direction="in" name="frame"/><arg type="s" direction="out" name="covers"/></method>
    <method name="HoldsIsland"><arg type="b" direction="out" name="holds"/></method>
    <method name="ShowIsland"><arg type="b" direction="in" name="shown"/></method>
  </interface>
</node>`;

/** Who a bus name belongs to: its process and that process's program. */
function caller(connection, sender, done) {
  connection.call(
    "org.freedesktop.DBus",
    "/org/freedesktop/DBus",
    "org.freedesktop.DBus",
    "GetConnectionUnixProcessID",
    new GLib.Variant("(s)", [sender]),
    new GLib.VariantType("(u)"),
    Gio.DBusCallFlags.NONE,
    1000,
    null,
    (bus, result) => {
      let pid = 0;
      let program = "";
      try {
        [pid] = bus.call_finish(result).deepUnpack();
        // Updated by its package while running, the program on disk is a new one.
        program = GLib.path_get_basename(GLib.file_read_link(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, "");
      } catch {
        // A process that's gone, or one the Shell may not look at.
      }
      done(pid, program);
    },
  );
}

export class Link {
  /**
   * @param {object} handlers What each of the app's requests does (the names in `XML`, less Hello),
   *   plus `linked(pid)`, called with the app's process, or 0 when it goes.
   */
  constructor(handlers) {
    this._handlers = handlers;
    this._connection = Gio.DBus.session;
    /** The linked app's unique bus name; null while none is. */
    this.app = null;
    this._watch = 0;
    this._exported = Gio.DBusExportedObject.wrapJSObject(XML, this._methods());
    this._exported.export(this._connection, PATH);
    this._owner = Gio.bus_own_name_on_connection(this._connection, NAME, Gio.BusNameOwnerFlags.REPLACE, null, null);
  }

  /** Each method checks the caller, and answers with what its handler returns. */
  _methods() {
    const methods = {
      HelloAsync: (params, invocation) => this._hello(params, invocation),
    };
    // Every handler but `linked` answers the method of its name.
    for (const name of Object.keys(this._handlers).filter((n) => n !== "linked")) {
      methods[`${name}Async`] = (params, invocation) => {
        if (invocation.get_sender() !== this.app) {
          invocation.return_dbus_error("com.cabbry.Pebble.Error.NotLinked", "Say Hello first.");
          return;
        }
        const signature = this._exported
          .get_info()
          .lookup_method(name)
          .out_args.map((a) => a.signature)
          .join("");
        const failed = (e) => {
          console.error(`Pebble: ${name}:`, e);
          invocation.return_dbus_error("com.cabbry.Pebble.Error.Failed", String(e?.message ?? e));
        };
        try {
          Promise.resolve(this._handlers[name](...params)).then(
            (out) => invocation.return_value(signature ? new GLib.Variant(`(${signature})`, [out]) : null),
            failed,
          );
        } catch (e) {
          failed(e);
        }
      };
    }
    return methods;
  }

  _hello([protocol], invocation) {
    const sender = invocation.get_sender();
    caller(this._connection, sender, (pid, program) => {
      if (!PROGRAMS.has(program)) {
        invocation.return_dbus_error("com.cabbry.Pebble.Error.NotPebble", `${program || "This program"} isn't Pebble.`);
        return;
      }
      // A newer start of Pebble takes over from the one before.
      this._unwatch();
      this.app = sender;
      this.protocol = protocol;
      this._watch = Gio.bus_watch_name_on_connection(this._connection, sender, Gio.BusNameWatcherFlags.NONE, null, () =>
        this._gone(sender),
      );
      this._handlers.linked(pid);
      invocation.return_value(new GLib.Variant("(u)", [PROTOCOL]));
    });
  }

  _gone(sender) {
    if (sender !== this.app) return;
    this._unwatch();
    this.app = null;
    this._handlers.linked(0);
  }

  _unwatch() {
    if (this._watch) Gio.bus_unwatch_name(this._watch);
    this._watch = 0;
  }

  /** Tell the app something (`method` on its object): no answer is awaited. */
  tell(method, value) {
    if (!this.app) return;
    this._connection.call(
      this.app,
      APP_PATH,
      APP_INTERFACE,
      method,
      new GLib.Variant("(s)", [typeof value === "string" ? value : JSON.stringify(value)]),
      null,
      Gio.DBusCallFlags.NO_AUTO_START,
      2000,
      null,
      (connection, result) => {
        try {
          connection.call_finish(result);
        } catch (e) {
          console.warn(`Pebble: the app didn't take ${method}: ${e.message}`);
        }
      },
    );
  }

  destroy() {
    this._unwatch();
    if (this.app) this._handlers.linked(0);
    this.app = null;
    Gio.bus_unown_name(this._owner);
    this._exported.unexport();
  }
}
