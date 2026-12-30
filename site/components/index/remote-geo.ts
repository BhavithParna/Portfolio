/* where the keys landed in the two renders of the remote: name, centre x, centre y, width, height (of the picture), turn in degrees; shift is how far a key moves in the picture when it goes down */

export type KeyBox = [name: string, x: number, y: number, w: number, h: number, turn: number];
export type RemoteGeo = {
  w: number;
  h: number;
  top: number;
  led: [number, number];
  shift: [number, number];
  keys: KeyBox[];
};

export const DESK: RemoteGeo = {
  w: 1000,
  h: 1300,
  top: 0.0785,
  led: [0.40176, 0.15752],
  shift: [-0.00022, 0.00718],
  keys: [
    ["1", 0.184, 0.2492, 0.1282, 0.0707, -7.7539],
    ["2", 0.3409, 0.2327, 0.1276, 0.0705, -7.7545],
    ["3", 0.4973, 0.2163, 0.1271, 0.0704, -7.7519],
    ["4", 0.2021, 0.3409, 0.1297, 0.0723, -7.8462],
    ["5", 0.3609, 0.3241, 0.1291, 0.0722, -7.8449],
    ["6", 0.519, 0.3073, 0.1286, 0.0721, -7.8465],
    ["7", 0.2207, 0.4348, 0.1312, 0.074, -7.937],
    ["8", 0.3813, 0.4176, 0.1306, 0.0739, -7.9399],
    ["9", 0.5413, 0.4004, 0.1301, 0.0738, -7.9368],
    ["guide", 0.2398, 0.5309, 0.1328, 0.0758, -8.035],
    ["0", 0.4023, 0.5133, 0.1322, 0.0757, -8.0336],
    ["play", 0.5641, 0.4957, 0.1316, 0.0756, -8.0347],
    ["up", 0.6618, 0.2254, 0.1326, 0.1363, -7.7805],
    ["down", 0.7206, 0.4516, 0.1364, 0.1443, -8.0075],
  ],
};
export const PHONE: RemoteGeo = {
  w: 1200,
  h: 360,
  top: 0.0972,
  led: [0.5, 0.19207],
  shift: [0.0, 0.01311],
  keys: [
    ["guide", 0.1637, 0.418, 0.1696, 0.4152, 0.0],
    ["down", 0.3728, 0.418, 0.1696, 0.4149, 0.0],
    ["up", 0.6272, 0.418, 0.1696, 0.4149, 0.0],
    ["play", 0.8363, 0.418, 0.1696, 0.4152, 0.0],
  ],
};
