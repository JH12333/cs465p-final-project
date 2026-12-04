import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';

const defaultColor = 0x397bd1;

const createPlayerModel = (nickname, color = defaultColor) => {
  const model = new Group();

  const bodyMaterial = new MeshStandardMaterial({ color });
  const faceMaterial = new MeshStandardMaterial({
    color: 0x263444,
  });

  // Create the body.
  const bodyGeometry = new BoxGeometry(0.6, 1.2, 0.4);
  const body = new Mesh(bodyGeometry, bodyMaterial);

  body.position.y = 0.6;

  // Create the head.
  const headGeometry = new BoxGeometry(0.5, 0.5, 0.5);
  const head = new Mesh(headGeometry, bodyMaterial);

  head.position.y = 1.45;

  // Add a face marker to indicate the player's direction.
  const faceGeometry = new BoxGeometry(0.35, 0.15, 0.02);
  const face = new Mesh(faceGeometry, faceMaterial);

  face.position.set(0, 1.45, -0.26);

  model.add(body, head, face);

  // Create the nickname label.
  const canvas = document.createElement('canvas');

  canvas.width = 512;
  canvas.height = 128;

  const context = canvas.getContext('2d');

  context.fillStyle = 'rgba(0, 0, 0, 0.65)';
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.font = 'bold 48px Arial';
  context.fillStyle = '#ffffff';
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  context.fillText(nickname, canvas.width / 2, canvas.height / 2, canvas.width - 32);

  const labelTexture = new CanvasTexture(canvas);
  labelTexture.colorSpace = SRGBColorSpace;

  const labelMaterial = new SpriteMaterial({
    map: labelTexture,
    transparent: true,
    depthWrite: false,
  });

  const label = new Sprite(labelMaterial);

  label.position.y = 1.95;
  label.scale.set(1.6, 0.4, 1);

  model.add(label);

  return {
    model,

    dispose() {
      model.removeFromParent();
      model.clear();

      bodyGeometry.dispose();
      headGeometry.dispose();
      faceGeometry.dispose();

      bodyMaterial.dispose();
      faceMaterial.dispose();

      labelTexture.dispose();
      labelMaterial.dispose();
    },
  };
};

export default createPlayerModel;
