export const vertex=`
attribute float shade;
attribute float coverage;
varying vec3 vPosition;
varying float vShade;
varying float vCoverage;
void main(){
  vShade=shade;
  vCoverage=coverage;
  vPosition=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`;
export const fragment=`
uniform vec3 tint;
uniform vec3 focus;
uniform float kind,mode,pulse,maxY,heightScale,hasFocus,contours;
varying vec3 vPosition;
varying float vShade;
varying float vCoverage;
void main(){
  vec3 c=tint*(.57+.47*vShade);
  float h=vPosition.y/max(1.0,maxY);
  float line=1.0-smoothstep(.02,.16,abs(fract(vPosition.y/5.0+.5)-.5));
  if(mode==1.0){
    c=mix(vec3(.026,.086,.128),tint,.29)*(.62+.5*vShade);
    if(kind==1.0)c=mix(vec3(.031,.19,.29),vec3(.18,.75,.95),pow(vShade,3.0)*.65+clamp(h,0.0,1.0)*.30);
    float grid=1.0-smoothstep(.02,.09,min(abs(fract(vPosition.x/20.0+.5)-.5),abs(fract(vPosition.z/20.0+.5)-.5)));
    if(kind==0.0)c+=vec3(.07,.24,.32)*grid;
    if(pulse>=0.0){float band=1.0-smoothstep(3.0,18.0,abs(length(vPosition.xz-focus.xz)-pulse));c+=vec3(.07,.48,.69)*band;}
  }
  if(mode==2.0){
    c=mix(vec3(.13,.27,.58),vec3(.34,.76,.62),smoothstep(0.0,.48,h));
    c=mix(c,vec3(.98,.75,.28),smoothstep(.53,1.0,h));
    c*=.63+.37*vShade;
  }
  if(mode==3.0){
    c=vCoverage>.006?vec3(.88,.55,.23):vec3(.37,.53,.61);
    if(vCoverage>.002&&vCoverage<.006)c=vec3(.23,.74,.71);
    c*=.52+.48*vShade;
  }
  if(kind==0.0&&contours>0.0)c=mix(c,vec3(.80,.93,.96),line*.38);
  if(kind==1.0&&hasFocus>0.0&&length(vPosition.xz-focus.xz)<3.0)c=mix(c,vec3(.99,.75,.30),.65);
  gl_FragColor=vec4(c,1.0);
}`;
