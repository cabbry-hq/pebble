"""The benchmark's sets: each module's ``candidates()`` gives sets of items before the
shared contamination check (``build.py``). A set is a dict with ``id``, ``lang``,
``domain``, ``role`` (``headline``, ``families`` or ``diagnostic``; see report.py),
``about``, ``items`` and ``dropped`` (a Counter of reasons items were left out), and
optionally ``measure``: a function of the items that survive the contamination check
whose dict is added to the set's entry in sets.json (statistics that must describe the
final items, not the candidates)."""
