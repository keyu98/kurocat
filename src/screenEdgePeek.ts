export type ScreenEdge = 'left' | 'right' | 'top' | 'bottom';
export type HeadBounds = [left: number, top: number, right: number, bottom: number];

// Pan (and only zoom out when needed) the projection so tall headwear is rendered
// into the source canvas before the 2D peek crop reads it.
export function fitBoundsToViewport(bounds: HeadBounds, padX: number, padY: number) {
  const minX = 2 * bounds[0] - 1;
  const maxX = 2 * bounds[2] - 1;
  const minY = 1 - 2 * bounds[3];
  const maxY = 1 - 2 * bounds[1];
  if (!(maxX > minX && maxY > minY)) return null;
  const zoom = Math.min(1, (2 - 2 * padX) / (maxX - minX), (2 - 2 * padY) / (maxY - minY));
  const x = Math.max(-1 + padX - zoom * minX, Math.min(0, 1 - padX - zoom * maxX));
  const y = Math.max(-1 + padY - zoom * minY, Math.min(0, 1 - padY - zoom * maxY));
  return { zoom, x, y };
}

export function placeCatAtEdge(
  edge: ScreenEdge, head: HeadBounds, width: number, height: number, alongEdge: number,
  { headwear = head, hachiware = false }: { headwear?: HeadBounds; hachiware?: boolean } = {},
) {
  const margin = width * (head[2] - head[0]) * 0.08;
  const left = Math.max(0, Math.floor(head[0] * width - margin));
  const right = Math.min(width, Math.ceil(head[2] * width + margin));
  // Keep Hachiware's full chin and tilt the ears farther inward so both cheeks clear the bezel.
  const chin = hachiware ? head[3] : head[3] - (head[3] - head[1]) * 0.09;
  const jaw = Math.min(height, Math.ceil(chin * height));
  const top = Math.max(0, Math.floor(Math.min(head[1], headwear[1]) * height - margin));
  if (right <= left || jaw <= top) return null;

  const side = edge === 'left' || edge === 'right';
  const headWidth = right - left;
  const center = (left + right) / 2;
  const tilt = hachiware ? 72 : 56;
  const angle = { left: tilt, right: -tilt, top: 180, bottom: 0 }[edge];
  const radians = angle * Math.PI / 180;
  const a = Math.cos(radians);
  const b = Math.sin(radians);
  const edgeX = edge === 'left' ? 0 : edge === 'right' ? width : width * alongEdge;
  const edgeY = edge === 'top' ? 0 : edge === 'bottom' ? height : height * alongEdge;
  const faceReveal = side ? Math.sign(angle) * headWidth * 0.035 : 0;
  const tx = edgeX + faceReveal - a * center + b * jaw;
  const ty = edgeY - b * center - a * jaw;

  // Keep the shoulders connected to the head in tilted poses. The viewport cuts the body at the bezel.
  const bottom = side ? Math.min(height, jaw + headWidth * 0.36) : jaw;
  const shoulderInset = side ? headWidth * 0.08 : 0;
  // Give headwear room in the crop while keeping the face and grips at their original anchors.
  const cropLeft = Math.max(0, Math.min(left, Math.floor(headwear[0] * width - margin)));
  const cropRight = Math.min(width, Math.max(right, Math.ceil(headwear[2] * width + margin)));
  const crop: [number, number][] = [
    [cropLeft, top], [cropRight, top], [cropRight, jaw], [right - shoulderInset, bottom],
    [left + shoulderInset, bottom], [cropLeft, jaw],
  ];
  const xs = crop.map(([u, v]) => (a * u - b * v + tx) / width);
  const ys = crop.map(([u, v]) => (b * u + a * v + ty) / height);
  const unit = (n: number) => Math.max(0, Math.min(1, n));
  const hitBounds: HeadBounds = [unit(Math.min(...xs)), unit(Math.min(...ys)), unit(Math.max(...xs)), unit(Math.max(...ys))];
  const gripAngle = { left: 90, right: -90, top: 180, bottom: 0 }[edge];
  const paws = side
    ? [[edgeX, edgeY + headWidth * (hachiware ? -0.33 : 0.09)], [edgeX, edgeY + headWidth * 0.33]]
    : [[edgeX - headWidth * 0.39, edgeY], [edgeX + headWidth * 0.39, edgeY]];
  const sourcePoint = (px: number, py: number): [number, number] =>
    [a * (px - tx) + b * (py - ty), -b * (px - tx) + a * (py - ty)];
  return {
    transform: [a, b, -b, a, tx, ty] as const,
    crop,
    hitBounds,
    pawWidth: headWidth * 0.23,
    paws: paws.map(([x, y], index) => ({ x, y, angle: gripAngle + (index === 0 ? -7 : 7) })),
    sourcePoint,
    sourceNdc(relX: number, relY: number): [number, number] {
      const [x, y] = sourcePoint(relX * width, relY * height);
      return [x / width * 2 - 1, 1 - y / height * 2];
    },
  };
}
