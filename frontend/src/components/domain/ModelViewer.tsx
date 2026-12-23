import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/Display';

async function parseModel(blob: Blob, extension: string): Promise<THREE.Object3D> {
  const material = new THREE.MeshStandardMaterial({ color: '#d9d2c3', roughness: 0.45, metalness: 0.05, side: THREE.DoubleSide });
  let object: THREE.Object3D;
  if (extension === 'obj') {
    object = new OBJLoader().parse(await blob.text());
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) child.material = material;
    });
  } else {
    const buffer = await blob.arrayBuffer();
    const geometry = extension === 'ply' ? new PLYLoader().parse(buffer) : new STLLoader().parse(buffer);
    geometry.computeVertexNormals();
    if (geometry.hasAttribute('color')) material.vertexColors = true;
    object = new THREE.Mesh(geometry, material);
  }
  // Centre and scale so any scanner unit fits the view.
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
  if (!Number.isFinite(sphere.radius) || sphere.radius === 0) throw new Error('empty model');
  const group = new THREE.Group();
  object.position.sub(sphere.center);
  group.add(object);
  group.scale.setScalar(1.2 / sphere.radius);
  return group;
}

export default function ModelViewer({ blob, extension }: { blob: Blob; extension: string }) {
  const [model, setModel] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setModel(null);
    setFailed(false);
    parseModel(blob, extension)
      .then((m) => !cancelled && setModel(m))
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [blob, extension]);

  if (failed) return <p className="p-10 text-center text-danger">تعذر قراءة المجسم ثلاثي الأبعاد، يمكنك تنزيل الملف.</p>;
  if (!model) return <Loading label="جار تجهيز المجسم..." />;
  return (
    <div>
      <div className="h-[60vh] overflow-hidden rounded-xl bg-slate-900">
        <Canvas key={view} camera={{ position: [0, -2.6, 1.8], up: [0, 0, 1], fov: 45 }}>
          <ambientLight intensity={0.9} />
          <directionalLight position={[3, -4, 5]} intensity={1.8} />
          <directionalLight position={[-4, 2, -2]} intensity={0.7} />
          <primitive object={model} />
          <OrbitControls makeDefault enablePan enableZoom enableRotate />
        </Canvas>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span>السحب للتدوير · العجلة للتقريب · الزر الأيمن للتحريك</span>
        <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setView(view + 1)}>إعادة ضبط العرض</Button>
      </div>
    </div>
  );
}
