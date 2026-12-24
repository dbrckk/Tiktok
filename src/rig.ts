import { Container, Graphics, Sprite, Texture } from 'pixi.js'

// All pivots and masks use a 240-unit character space, with the feet at y=240.
const shapes = [
  {
    head: [59, 0, 180, 0, 174, 79, 148, 63, 121, 60, 101, 32],
    arm: [20, 106, 38, 83, 86, 75, 105, 129, 53, 152, 20, 136],
    fist: [77, 72, 117, 56, 148, 68, 146, 122, 98, 136, 77, 122],
    hip: 127,
    foot: 93,
  },
  {
    head: [83, 0, 183, 0, 188, 77, 150, 62, 132, 52],
    arm: [10, 99, 51, 78, 94, 83, 101, 135, 47, 150, 10, 134],
    fist: [71, 79, 114, 59, 150, 69, 154, 124, 94, 141, 71, 120],
    hip: 132,
    foot: 95,
  },
  {
    head: [106, 0, 203, 0, 191, 79, 144, 61, 125, 34],
    arm: [55, 87, 82, 61, 113, 62, 105, 116, 79, 127, 56, 116],
    fist: [87, 77, 127, 57, 165, 73, 163, 129, 111, 113, 85, 110],
    hip: 121,
    foot: 88,
  },
  {
    head: [112, 0, 205, 0, 201, 79, 155, 66, 139, 49],
    arm: [0, 92, 34, 62, 90, 68, 99, 134, 42, 151, 0, 133],
    fist: [67, 72, 102, 49, 149, 58, 158, 121, 133, 141, 81, 131],
    hip: 139,
    foot: 90,
  },
  {
    head: [114, 0, 205, 0, 185, 69, 145, 54],
    arm: [0, 99, 34, 68, 69, 79, 68, 134, 21, 155, 0, 128],
    fist: [39, 86, 77, 63, 101, 84, 101, 123, 53, 140, 38, 121],
    hip: 142,
    foot: 102,
  },
]

export function rig(texture: Texture, index: number, color: number) {
  const shape = shapes[index]
  const root = new Container()
  root.scale.set(430 / 240)
  root.pivot.set(120, 240)
  function segment(points: number[], x: number, y: number) {
    const group = new Container()
    const plate = new Sprite(texture)
    plate.width = plate.height = 240
    const mask = new Graphics().poly(points).fill(0xffffff)
    plate.mask = mask
    group.addChild(plate, mask)
    group.position.set(x, y)
    group.pivot.set(x, y)
    root.addChild(group)
    return group
  }
  const h = shape.hip
  const legs = [0, 1].map((side) => {
    const a = side * 120
    const b = a + 120
    const knee = side ? 178 : shape.foot
    const thigh = segment([a, h, b, h, b, 183, a, 183], knee, h)
    const shin = segment([a, 180, b, 180, b, 240, a, 240], knee, 181)
    return { thigh, shin }
  })
  const torso = segment([0, 0, 240, 0, 240, h + 3, 0, h + 3], 120, h)
  const head = segment(shape.head, 147, 55)
  const elbow = new Graphics()
  root.addChild(elbow)
  const arm = segment(shape.arm, 67, 81)
  const fist = segment(shape.fist, 90, 100)
  function pose(punch: number, idle: number, block: boolean, step: number, hurt: number) {
    const reach = 124 * punch - (block ? 12 : 0)
    torso.rotation = 0.024 * idle - 0.09 * hurt + punch * 0.046 - (block ? 0.06 : 0)
    head.rotation = 0.035 * idle - 0.19 * hurt
    head.y = 55 + idle * 2 + (block ? 5 : 0) + hurt * 4
    for (const [i, leg] of legs.entries()) {
      leg.thigh.rotation = (i ? 1 : -1) * 0.094 * step
      leg.shin.x = leg.shin.pivot.x - Math.sin(leg.thigh.rotation) * (181 - h)
      leg.shin.rotation = -leg.thigh.rotation * 0.8
    }
    const lift = block ? 37 : 8 * punch
    arm.rotation = -0.13 * punch + idle * 0.02
    arm.x = 67 + reach * 0.48
    arm.y = 81 - lift * 0.6
    fist.position.set(90 + reach, 100 - lift + idle)
    fist.rotation = -0.16 * punch - (block ? 0.3 : 0)
    elbow.clear()
    if (punch > 0.08 || block) {
      for (const [width, paint] of [
        [34, 0x080c19],
        [25, 0x485267],
        [5, color],
      ]) {
        elbow
          .moveTo(60, 95)
          .lineTo(98 + reach, 103 - lift)
          .stroke({ width, color: paint, cap: 'round' })
      }
    }
  }
  return { root, pose }
}
