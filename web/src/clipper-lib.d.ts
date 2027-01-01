// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Typen für clipper-lib, soweit das 3D-Modell sie braucht. Das Paket bringt selbst keine mit.
declare module "clipper-lib" {
  interface IntPoint {
    X: number;
    Y: number;
  }
  type Path = IntPoint[];
  interface PolyTree {
    Total(): number;
  }

  const lib: {
    Clipper: {
      new (): {
        AddPaths(p: Path[], art: number, zu: boolean): boolean;
        Execute(op: number, out: PolyTree, a: number, b: number): boolean;
      };
      Orientation(p: Path): boolean;
    };
    ClipperOffset: new (
      miter?: number,
      bogen?: number,
    ) => { AddPaths(p: Path[], ecke: number, ende: number): void; Execute(out: Path[], d: number): void };
    PolyTree: new () => PolyTree;
    JS: { PolyTreeToExPolygons(t: PolyTree): Array<{ outer: Path; holes: Path[] }> };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number };
    PolyType: { ptSubject: number; ptClip: number };
    PolyFillType: { pftNonZero: number };
    JoinType: { jtMiter: number };
    EndType: { etClosedPolygon: number };
  };

  export default lib;
}
