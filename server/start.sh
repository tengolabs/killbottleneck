#!/bin/sh
# Starts the server and tells it how much memory it may use.
#
# In a container with a memory limit the server used to know nothing about the limit: it tidied up its memory only once it had
# doubled, and the system killed the whole instance before that. With GOMEMLIMIT it tidies up in time, and the assistant lets
# in only as many messages at once as fit (pb_hooks/chat-queue.js). Seven tenths are for the server: the database keeps what it
# has read next to that, and GOMEMLIMIT does not count it (measured with 60 big projects, 24 Dec 2026: 45 to 60 MB).
# A container without a limit stays as it was; a GOMEMLIMIT of your own is kept.
if [ -z "$GOMEMLIMIT" ]; then
  max=$(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null)
  case "$max" in
    "" | *[!0-9]*) ;; # "max" = no limit
    *) if [ "$max" -lt 1099511627776 ]; then export GOMEMLIMIT=$((max / 100 * 70)); fi ;; # the old cgroups say "no limit" by an enormous number
  esac
fi
exec "$@"
