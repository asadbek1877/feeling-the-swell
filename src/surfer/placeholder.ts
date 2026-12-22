import * as THREE from 'three';

/** Grey-box rider (1.75 m, crouched) for judging scale. Replaced in M5. */
export function createPlaceholderSurfer(): THREE.Group {
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new THREE.SphereGeometry(1, 20, 10), 0xf2ece2, 0, 0.05, 0).scale.set(0.25, 0.05, 0.95);
  add(new THREE.SphereGeometry(1, 16, 8), 0xd8352a, 0, 0.055, 0.66).scale.set(0.17, 0.048, 0.32);
  add(new THREE.CapsuleGeometry(0.17, 0.35, 4, 10), 0x1d1f26, 0, 0.42, -0.05).rotation.x = 0.5;
  add(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), 0xc98d62, 0, 0.92, 0.08).rotation.x = 0.35;
  add(new THREE.SphereGeometry(0.12, 12, 8), 0xc9a36a, 0, 1.36, 0.24);
  add(new THREE.CapsuleGeometry(0.05, 1.25, 4, 8), 0xc98d62, 0, 1.08, 0.12).rotation.z = Math.PI / 2;
  return group;
}
