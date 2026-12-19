#!/bin/zsh
# Bakes the Drake skin's objects inside the room's light (room-src/skin_object.py) and copies them
# to both public folders. Usage: room-src/skins/drake/bake.sh [names...] (default: all).
# Takes the shared bake lock (.work/skins/bake.lock, mkdir) around each bake.
set -u
ROOT=/Users/bhavi/Documents/Portfolio
BL=/Applications/Blender.app/Contents/MacOS/Blender
LOCK=$ROOT/.work/skins/bake.lock
names=("$@")
[ ${#names} -eq 0 ] && names=(plaques desk chain owl bucket)
typeset -A SIZE=(plaques 1024 desk 1024 chain 512 owl 512 bucket 512)
held=0
trap '[ $held -eq 1 ] && rmdir $LOCK 2>/dev/null' EXIT INT TERM
for n in $names; do
  at=$(python3 -c "import json;print(','.join(str(v) for v in json.load(open('$ROOT/.work/skins/drake/models/$n.json'))['at']))")
  until mkdir $LOCK 2>/dev/null; do sleep 5; done
  held=1
  rm -rf $ROOT/public/room/skins/drake/$n $ROOT/.work/bake/skins/drake_$n
  $BL -b --factory-startup --python-exit-code 1 -P $ROOT/room-src/skin_object.py -- --skin drake --name $n \
      --glb $ROOT/.work/skins/drake/models/$n.glb --at $at --yaw 0 --size ${SIZE[$n]} --samples 512 > $ROOT/.work/skins/drake/bake-$n.log 2>&1
  rc=$?
  rmdir $LOCK; held=0
  echo "$n rc=$rc $(grep -o 'skin object drake_.*' $ROOT/.work/skins/drake/bake-$n.log | tail -1)"
  if [ $rc -eq 0 ]; then
    mkdir -p $ROOT/site/public/room/skins/drake
    rm -rf $ROOT/site/public/room/skins/drake/$n
    cp -R $ROOT/public/room/skins/drake/$n $ROOT/site/public/room/skins/drake/$n
  fi
done
