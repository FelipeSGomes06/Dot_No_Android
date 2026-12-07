import * as T from './vendor/three.module.js';
import { RectAreaLightUniformsLib } from './vendor/jsm/lights/RectAreaLightUniformsLib.js';

RectAreaLightUniformsLib.init();

function displayMaterial(texture) {
  const material = new T.MeshBasicMaterial({ map: texture, toneMapped: false });
  const power = { value: 1 };
  material.userData.screenPower = power;
  material.onBeforeCompile = shader => {
    shader.uniforms.screenPower = power;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 glassNormal;
      varying vec3 glassEye;`).replace('#include <project_vertex>', `#include <project_vertex>
      glassNormal = normalize(normalMatrix * normal);
      glassEye = -mvPosition.xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform float screenPower;
      varying vec3 glassNormal;
      varying vec3 glassEye;`).replace('#include <opaque_fragment>', `
      // Lift luminous midtones while retaining detail near white.
      vec3 emission = 1.48 * outgoingLight / (1.0 + 0.48 * outgoingLight);
      // A long studio softbox reflected in the cover glass.
      vec3 eye = normalize(glassEye);
      vec3 n = normalize(glassNormal);
      // Real panels lose brightness off-axis.
      emission *= mix(0.72, 1.0, sqrt(clamp(dot(n, eye), 0.0, 1.0)));
      vec3 reflected = inverseTransformDirection(reflect(-eye, n), viewMatrix);
      float strip = dot(reflected, normalize(vec3(0.93, 0.36, 0.0))) + 0.21;
      float softbox = exp(-strip * strip * 210.0);
      float fresnel = pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 5.0);
      vec3 reflection = vec3(0.80, 0.91, 1.0) *
        (0.002 + 0.062 * softbox + fresnel * (0.022 + 0.22 * softbox));
      outgoingLight = 1.1 * emission * screenPower + 0.12 * reflection; // um pouco acima de 1: só a tela passa do limiar do bloom
      #include <opaque_fragment>`);
  };
  return material;
}

// Dimensions in millimetres, display facing +Z.
export function createPhone(texture, aspect = texture.image.width / texture.image.height) {
  const phone = new T.Group();
  phone.name = 'Celular Red';
  const h = 157, w = h * aspect;
  const metal = (color, metalness=.76, roughness=.32) => new T.MeshStandardMaterial({color,metalness,roughness});
  const frame=metal(0x525960), edge=metal(0x929da6), dark=metal(0x10141b,.35), back=metal(0x28343c,.48,.46), lens=metal(0x152f45,.58,.13);
  function outline(width,height,r) {
    const s=new T.Shape(), x=width/2,y=height/2;
    s.moveTo(-x+r,-y); s.lineTo(x-r,-y); s.quadraticCurveTo(x,-y,x,-y+r);
    s.lineTo(x,y-r); s.quadraticCurveTo(x,y,x-r,y); s.lineTo(-x+r,y); s.quadraticCurveTo(-x,y,-x,y-r);
    s.lineTo(-x,-y+r); s.quadraticCurveTo(-x,-y,-x+r,-y); return s;
  }
  function mesh(name,geo,mat,x,y,z) {
    const m=new T.Mesh(geo,mat); m.name=name; m.position.set(x,y,z); phone.add(m); return m;
  }
  function slab(name,width,height,r,depth,bevel,mat,x,y,z) {
    return mesh(name,new T.ExtrudeGeometry(outline(width,height,r),{depth,bevelEnabled:true,bevelSize:bevel,bevelThickness:bevel,bevelSegments:4,curveSegments:12}),mat,x,y,z);
  }
  slab('Chassi',w+2.8,h+2.8,7.2,6.2,.7,frame,0,0,-3.1);
  slab('Tampa acetinada',w+2,h+2,7,.45,.52,back,0,0,-3.94);
  slab('Aro polido',w+2.4,h+2.4,7,.16,.26,edge,0,0,3.52);
  const bezel=new T.MeshPhysicalMaterial({color:0x07090c,roughness:.18,metalness:0,clearcoat:1,clearcoatRoughness:.04});
  slab('Vidro frontal',w+1.9,h+1.9,6.8,.24,.22,bezel,0,0,3.76);
  const screenGeo=new T.ShapeGeometry(outline(w,h,6.1),24), pos=screenGeo.attributes.position,uv=screenGeo.attributes.uv;
  for(let i=0;i<pos.count;i++) uv.setXY(i,pos.getX(i)/w+.5,pos.getY(i)/h+.5);
  texture.colorSpace=T.SRGBColorSpace;
  const screen=mesh('Tela',screenGeo,displayMaterial(texture),0,0,4.48);
  // Cover glass: black and additive, so only the real environment reflection is added over the display.
  const glass=new T.MeshPhysicalMaterial({color:0x000000,roughness:.03,metalness:0,ior:1.52,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false});
  const cover=mesh('Vidro da tela',new T.ShapeGeometry(outline(w+1.9,h+1.9,6.8),24),glass,0,0,4.56); cover.renderOrder=1;
  // The lit display as an area light on Red, the floor and the bezel; atualizarLuz() sizes it and follows screenPower.
  const light=new T.RectAreaLight(0xe8f4f0,0,w,h); light.name='Luz da tela'; light.position.z=4.7; light.rotation.y=Math.PI; phone.add(light);
  phone.userData.luz={light,power:screen.material.userData.screenPower,w,h};
  for(const [name,y,len] of [['Volume',25,19],['Liga-desliga',1,11]]) {
    const b=slab(name,2.4,len,1.1,.48,.24,edge,w/2+2.05,y,0); b.rotation.y=Math.PI/2;
  }
  const cx=w/2-12,cy=h/2-20;
  slab('Ilha de câmeras',17,32,5,.9,.65,frame,cx,cy,-5.7);
  function disc(name,r,depth,mat,x,y,z) {
    const m=mesh(name,new T.CylinderGeometry(r,r,depth,48),mat,x,y,z); m.rotation.x=Math.PI/2;
  }
  for(const dy of [-7,7]) {
    disc('Aro da lente',6,1.65,edge,cx,cy+dy,-6.4);
    disc('Vedação',5.5,.35,dark,cx,cy+dy,-7.32);
    disc('Óptica',4.15,.32,lens,cx,cy+dy,-7.53);
    disc('Pupila',2.05,.08,dark,cx,cy+dy,-7.73);
  }
  disc('Flash',2.05,.3,metal(0xffe9bd,.1),cx-13,cy+8,-4.48);
  function bottom(name,width,height,r,x,mat,yOffset=0) {
    const m=mesh(name,new T.ShapeGeometry(outline(width,height,r),12),mat,x,-h/2-2.11-yOffset,0); m.rotation.x=Math.PI/2;
  }
  bottom('USB-C aro',9,3,1.4,0,edge); bottom('USB-C interior',8,2.35,1.1,0,dark,.02);
  for(let i=0;i<6;i++) bottom('Grade de áudio',1.05,1.65,.5,12+i*2.1,dark);
  bottom('Microfone',1,1,.5,-13,dark);
  phone.userData.screenName=screen.name;
  return phone;
}


// Area-light width/height are in world units (three drops the object's scale), so resize from the phone's scale.
export function atualizarLuz(phone, nits = 7) {
  const { light, power, w, h } = phone.userData.luz, s = phone.scale.x;
  light.width = w * s; light.height = h * s; light.intensity = nits * power.value;
}

// Time in seconds. The first cue wakes the display, the second puts it to sleep.
export function screenPowerAt(seconds) {
  const wake = T.MathUtils.smoothstep(seconds, 0.45, 1.05);
  const sleep = T.MathUtils.smoothstep(seconds, 3.65, 4.05);
  return (wake * (1 - sleep)) ** 2;
}