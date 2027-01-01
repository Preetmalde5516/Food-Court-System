import { useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Sparkles, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import type { Stall } from '../types'
import type { Props } from './Viewport'
const distance = 10.3
// Project each storefront onto a relief mesh. Pavement meets the vertical
// facade at the stool feet and continues toward the viewer at floor level.
function surface(style: number, offset: number) {
  const geo = new THREE.PlaneGeometry(6, 7.5, 54, 90)
  const { position: p, uv } = geo.attributes
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i),
      y = p.getY(i)
    const trim = THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.16)
    const ridge = (at: number, width: number) =>
      Math.exp(-(((v - at) / width) ** 2))
    const z =
      v < 0.19
        ? distance * (1 - 0.31 / (0.5 - v))
        : trim *
          (0.17 * ridge(0.59, 0.064) +
            0.12 * ridge(0.34, 0.06) -
            0.06 * ridge(0.46, 0.055))
    p.setXYZ(
      i,
      (p.getX(i) + offset) * (1 - z / distance) - offset,
      y * (1 - z / distance),
      z,
    )
    uv.setX(i, ((style % 3) + u) / 3)
  }
  return geo
}
function Booth({
  stall,
  index,
  count,
  pick,
  paused,
}: {
  stall: Stall
  index: number
  count: number
  pick: Props['pick']
  paused: boolean
}) {
  const texture = useTexture(stall.style < 3 ? '/east.png' : '/west.png')
  texture.colorSpace = THREE.SRGBColorSpace
  const offset = (index - (count - 1) / 2) * 6
  const geometry = useMemo(
    () => surface(stall.style, offset),
    [stall.style, offset],
  )
  const glow = useRef<THREE.MeshBasicMaterial>(null!)
  useFrame(({ clock }) => {
    if (!paused)
      glow.current.opacity =
        0.04 + 0.035 * Math.sin(clock.elapsedTime * 2 + index)
  })
  return (
    <group position={[offset, 0, 0]}>
      <mesh
        geometry={geometry}
        onClick={(e) => {
          e.stopPropagation()
          pick(index)
        }}
      >
        <meshBasicMaterial
          map={texture}
          color={stall.status === 'Sold out' ? '#888888' : 'white'}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={geometry} position-z={0.002}>
        <meshBasicMaterial
          ref={glow}
          transparent
          map={texture}
          opacity={0.04}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      {!paused && (
        <Sparkles
          count={19}
          scale={[5, 4, 2]}
          position={[0, 0, 1]}
          speed={0.32}
          size={2.4}
          color="#ffda88"
        />
      )}
    </group>
  )
}
function Tables() {
  return (
    <>
      {[-6, -3, 3, 6].map((x) => (
        <group key={x} position={[x, -2.32, 5.8]}>
          <mesh position-y={1.25}>
            <cylinderGeometry args={[0.86, 0.86, 0.1, 48]} />
            <meshStandardMaterial color="#995334" />
          </mesh>
          <mesh position-y={0.6}>
            <cylinderGeometry args={[0.07, 0.15, 1.25]} />
            <meshStandardMaterial color="#231927" />
          </mesh>
          <mesh position-y={1.47}>
            <cylinderGeometry args={[0.09, 0.13, 0.35, 16]} />
            <meshStandardMaterial emissive="#ff923a" emissiveIntensity={1.4} />
          </mesh>
          {[1.31, 1.65].map((y) => (
            <mesh key={y} position-y={y}>
              <cylinderGeometry args={[0.12, 0.13, 0.038, 24]} />
              <meshStandardMaterial color="#51342c" />
            </mesh>
          ))}
          <mesh position-y={0.05}>
            <cylinderGeometry args={[0.28, 0.45, 0.1, 32]} />
            <meshStandardMaterial color="#251b22" />
          </mesh>
          <pointLight
            position={[0, 1.6, 0]}
            intensity={2}
            distance={3}
            color="#ffaa52"
          />
          {[-1, 1].map((d) => (
            <group key={d} position={[1.12 * d, 0, 0]}>
              <mesh position-y={0.74}>
                <cylinderGeometry args={[0.34, 0.34, 0.12, 30]} />
                <meshStandardMaterial color="#b13720" />
              </mesh>
              <mesh position-y={0.37}>
                <cylinderGeometry args={[0.06, 0.12, 0.74]} />
                <meshStandardMaterial color="#312127" />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  )
}
function Rig({ layout, shot, focus, row, paused, mobile, pick }: Props) {
  const cam = useRef<THREE.PerspectiveCamera>(null!)
  const time = useRef(0)
  const { width, height } = useThree((s) => s.size)
  const aspect = width / height
  const span = row.length * 6
  const scaleY = span / aspect / 7.5
  const motion = layout.motion / 100
  const focal = (focus - (row.length - 1) / 2) * 6
  useFrame(({ pointer }, delta) => {
    const c = cam.current
    if (!c) return
    if (!paused) time.current += delta * motion
    const t = time.current
    const pan = motion * (pointer.x * 0.24 + Math.sin(t * 0.5) * 0.08)
    const close = shot === 1,
      fly = shot === 2,
      radar = shot === 3
    const smooth =
      motion && !paused
        ? Math.min(1, 1 - Math.exp(-delta * (7 - 4 * motion)))
        : 1
    const z = fly
      ? 8.65 + Math.cos(t * 0.55) * 1.25
      : close
        ? row.length === 1
          ? 8.6
          : 5.6
        : radar
          ? 11
          : distance
    const x = close
      ? focal + (row.length === 1 ? 0 : span * 0.075)
      : fly
        ? Math.sin(t * 0.62) * span * 0.053
        : pan
    const y = fly ? -0.65 : radar ? 8 : close ? -0.25 : 0
    c.position.lerp(new THREE.Vector3(x, y * scaleY, z), smooth)
    c.rotation.y = THREE.MathUtils.lerp(
      c.rotation.y,
      close ? 0 : fly ? x * 0.09 : pan * 0.085,
      smooth,
    )
    c.rotation.x = THREE.MathUtils.lerp(
      c.rotation.x,
      radar ? -Math.atan2(8 * scaleY, 9) : fly ? 0.06 : 0,
      smooth,
    )
    const fov =
      (THREE.MathUtils.radToDeg(2 * Math.atan(span / 2 / aspect / distance)) *
        layout.fov) /
      40
    c.fov = THREE.MathUtils.lerp(c.fov, Math.min(105, fov), smooth)
    c.updateProjectionMatrix()
  })
  return (
    <>
      <PerspectiveCamera
        ref={cam}
        makeDefault
        position={[0, 0, distance]}
        fov={THREE.MathUtils.radToDeg(
          2 * Math.atan(span / 2 / aspect / distance),
        )}
      />
      <ambientLight intensity={1.4} />
      <group scale={[1, scaleY, 1]}>
        {shot === 3 ? (
          <Floor row={row} pick={pick} />
        ) : (
          row.map((s, i) => (
            <Booth
              key={s.id}
              stall={s}
              index={i}
              count={row.length}
              pick={pick}
              paused={paused || !motion}
            />
          ))
        )}
        {(shot === 2 || shot === 3) && <Tables />}
      </group>
    </>
  )
}
function Floor({ row, pick }: Pick<Props, 'row' | 'pick'>) {
  return (
    <>
      <color attach="background" args={['#100f18']} />
      <directionalLight position={[2, 7, 4]} intensity={2} />
      <mesh position={[0, -2.45, 1]}>
        <boxGeometry args={[24, 0.22, 17]} />
        <meshStandardMaterial color="#282432" />
      </mesh>
      <gridHelper
        args={[22, 22, '#564958', '#44394b']}
        position={[0, -2.32, 1]}
      />
      {row.map((s, i) => (
        <Miniature
          key={s.id}
          stall={s}
          x={(i - (row.length - 1) / 2) * 6}
          onPick={() => pick(i)}
        />
      ))}
    </>
  )
}
function Miniature({
  stall,
  x,
  onPick,
}: {
  stall: Stall
  x: number
  onPick: () => void
}) {
  const sheet = useTexture(stall.style < 3 ? '/east.png' : '/west.png')
  const map = useMemo(() => {
    const t = sheet.clone()
    t.colorSpace = THREE.SRGBColorSpace
    t.repeat.set(1 / 3, 0.7)
    t.offset.set((stall.style % 3) / 3, 0.19)
    t.needsUpdate = true
    return t
  }, [sheet, stall.style])
  const color = [
    '#b23925',
    '#16877e',
    '#397156',
    '#dd7223',
    '#35bbae',
    '#c55279',
  ][stall.style]
  return (
    <group position={[x, -2.3, 0.3]} onClick={onPick}>
      <mesh position-y={1.9}>
        <boxGeometry args={[5.28, 3.8, 3]} />
        <meshStandardMaterial color="#433445" />
      </mesh>
      <mesh position={[0, 1.9, 1.51]}>
        <planeGeometry args={[5.27, 3.8]} />
        <meshBasicMaterial map={map} />
      </mesh>
      <mesh position-y={3.91}>
        <boxGeometry args={[5.6, 0.26, 3.4]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 1, 1.89]}>
        <boxGeometry args={[4.9, 0.2, 0.8]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <pointLight
        color={color}
        intensity={14}
        distance={5}
        position={[0, 1, 2.55]}
      />
    </group>
  )
}
export default function Stage(p: Props) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={p.paused || !p.layout.motion ? 'demand' : 'always'}
      gl={{ alpha: true, antialias: true, toneMapping: THREE.NoToneMapping }}
    >
      <Rig {...p} />
    </Canvas>
  )
}
