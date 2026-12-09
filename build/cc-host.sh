#!/bin/bash
export LD_LIBRARY_PATH=/home/loong/sysroot/usr/lib/x86_64-linux-gnu:/home/loong/sysroot/lib/x86_64-linux-gnu
exec /home/loong/sysroot/usr/bin/x86_64-linux-gnu-gcc-15 --sysroot=/home/loong/sysroot -B/home/loong/sysroot/usr/lib/gcc/x86_64-linux-gnu/15 "$@"
