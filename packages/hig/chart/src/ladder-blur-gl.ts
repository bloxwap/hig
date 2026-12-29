/**
 * The altimeter ladder's motion blur on the GPU (WebGL2). The ladder is drawn into its own 2D canvas each frame, as it always
 * was; this uploads that canvas as a texture and draws it into a WebGL2 canvas through a shader that averages `samples`
 * positions along the path the ladder took while the shutter was open, the way Motion+'s `motionBlur` blends poses. At rest
 * the shader returns the ladder untouched. `createLadderBlurGL` returns null where WebGL2 is missing or fails, and the chart
 * keeps its canvas-drawn copies.
 */
/** Viewport mapping when `source` is a taller pre-rendered ladder strip translated vertically on the GPU. */
export interface LadderBlurView {
 /** Backing pixel height of the viewport canvas (defaults to `source.height`). */
 viewHeight:number;
 /** Vertical offset in device pixels of the viewport top from the top of `source` (defaults to `0`). */
 offsetY:number;
 /** Vertical spacing between adjacent ladder ticks in device pixels; `0` disables empty-row skipping. */
 tickPitch?:number;
 /** Screen Y (from viewport top, in device pixels) of any tick row center, for empty-row skipping and target-label masking. */
 tickOriginY?:number;
 /** Half-height of a ladder label in device pixels for empty-row skipping (defaults to `11`). */
 halfGlyph?:number;
 /** Normalized horizontal cutoff (`u < labelMaxU`) below which label text sits and can be masked by `hideBands` while keeping tick marks visible. */
 labelMaxU?:number;
 /** Pre-expanded vertical `[top, bottom]` bands in device pixels where colliding ladder label rows are hidden (up to 8). */
 hideBands?:readonly (readonly [number,number])[];
}
export interface LadderBlurGL {
 /** Draws `source` into the GPU canvas, smeared by `travel` device pixels (down positive) at `weight` (0 sharp, 1 full). Pass `upload=false` to reuse the previously uploaded texture. */
 draw(source:HTMLCanvasElement,travel:number,weight:number,upload?:boolean,view?:LadderBlurView):void;
 /** Clears the GPU canvas to transparent without uploading a texture. */
 clear():void;
 /** Maximum supported 2D texture dimension (`MAX_TEXTURE_SIZE`), for sizing pre-rendered ladder strips safely. */
 readonly maxTextureSize:number;
 /** Frees the GPU objects. */
 dispose():void;
}
/** Positions averaged per pixel: Motion+'s default `quality`. */
export const LADDER_BLUR_SAMPLES=24;
const MAX_HIDE_BANDS=8;
const vertex=`#version 300 es
out vec2 uv;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const fragment=(samples:number)=>`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform float travel;
uniform float weight;
uniform float viewScale;
uniform float shiftV;
uniform float viewH;
uniform float travelPx;
uniform float tickPitch;
uniform float tickOriginY;
uniform float halfGlyph;
uniform float labelMaxU;
uniform int hideCount;
uniform vec2 hideBands[${MAX_HIDE_BANDS}];
out vec4 color;
bool hiddenAt(float y){
 float row=tickOriginY+round((y-tickOriginY)/tickPitch)*tickPitch;
 for(int j=0;j<${MAX_HIDE_BANDS};j++){
  if(j>=hideCount)break;
  if(row>hideBands[j].x&&row<hideBands[j].y)return true;
 }
 return false;
}
void main(){
 float yScreen=(1.0-uv.y)*viewH;
 if(tickPitch>0.0){
  float lo=min(yScreen,yScreen+travelPx)-halfGlyph;
  float hi=max(yScreen,yScreen+travelPx)+halfGlyph;
  if(floor((hi-tickOriginY)/tickPitch)<ceil((lo-tickOriginY)/tickPitch)){
   color=vec4(0.0);
   return;
  }
 }
 vec2 base=vec2(uv.x,uv.y*viewScale+shiftV);
 bool checkHide=hideCount>0&&uv.x<labelMaxU&&tickPitch>0.0;
 vec4 sharp=(checkHide&&hiddenAt(yScreen))?vec4(0.0):texture(source,base);
 if(weight<=0.0){color=sharp;return;}
 // Content that moved down by travel was, during the shutter, at every point between here and travel above: so this pixel
 // shows the ladder from up to travel below it. The texture is flipped, so down is towards smaller v.
 vec4 sum=sharp;
 if(checkHide){
  for(int i=1;i<${samples};i++){float t=float(i)/${(samples-1).toFixed(1)};if(!hiddenAt(yScreen+travelPx*t))sum+=texture(source,base-vec2(0.0,travel*t));}
 }else{
  for(int i=1;i<${samples};i++){float t=float(i)/${(samples-1).toFixed(1)};sum+=texture(source,base-vec2(0.0,travel*t));}
 }
 color=mix(sharp,sum/${samples.toFixed(1)},weight);
}`;
export function createLadderBlurGL(canvas:HTMLCanvasElement,samples=LADDER_BLUR_SAMPLES):LadderBlurGL|null{
 // Anything a driver or a stand-in canvas gets wrong here leaves the chart on its canvas-drawn copies.
 try{return setUp(canvas,samples);}catch{return null;}
}
function setUp(canvas:HTMLCanvasElement,samples:number):LadderBlurGL|null{
 let gl:WebGL2RenderingContext|null=null;
 try{gl=canvas.getContext('webgl2',{premultipliedAlpha:true,alpha:true,antialias:false,preserveDrawingBuffer:false});}catch{gl=null;}
 if(!gl||typeof gl.createShader!=='function')return null;
 const compile=(type:number,source:string)=>{const shader=gl!.createShader(type);if(!shader)return null;gl!.shaderSource(shader,source);gl!.compileShader(shader);if(!gl!.getShaderParameter(shader,gl!.COMPILE_STATUS)){gl!.deleteShader(shader);return null;}return shader;};
 const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment(samples)),program=gl.createProgram();
 if(!vs||!fs||!program){if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);if(program)gl.deleteProgram(program);return null;}
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);return null;}
 const texture=gl.createTexture(),vao=gl.createVertexArray();
 if(!texture||!vao){if(texture)gl.deleteTexture(texture);if(vao)gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);return null;}
 gl.useProgram(program);gl.bindVertexArray(vao);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
 gl.clearColor(0,0,0,0);
 const rawMax=typeof gl.getParameter==='function'?Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)):0;
 const maxTextureSize=Number.isFinite(rawMax)&&rawMax>=256?rawMax:4096;
 const travelAt=gl.getUniformLocation(program,'travel'),weightAt=gl.getUniformLocation(program,'weight'),sourceAt=gl.getUniformLocation(program,'source');
 const viewScaleAt=gl.getUniformLocation(program,'viewScale'),shiftVAt=gl.getUniformLocation(program,'shiftV'),viewHAt=gl.getUniformLocation(program,'viewH');
 const travelPxAt=gl.getUniformLocation(program,'travelPx'),tickPitchAt=gl.getUniformLocation(program,'tickPitch'),tickOriginYAt=gl.getUniformLocation(program,'tickOriginY');
 const halfGlyphAt=gl.getUniformLocation(program,'halfGlyph'),labelMaxUAt=gl.getUniformLocation(program,'labelMaxU');
 const hideCountAt=gl.getUniformLocation(program,'hideCount'),hideBandsAt=gl.getUniformLocation(program,'hideBands');
 gl.uniform1i(sourceAt,0);
 const hideBuf=new Float32Array(MAX_HIDE_BANDS*2);
 let lost=false,texWidth=0,texHeight=0;
 const onLost=()=>{lost=true;};
 canvas.addEventListener('webglcontextlost',onLost);
 const paint=(gl:WebGL2RenderingContext,source:HTMLCanvasElement,travel:number,weight:number,upload:boolean,view?:LadderBlurView)=>{
   const texW=source.width,texH=source.height;
   const outW=texW,outH=view?view.viewHeight:texH;
   if(canvas.width!==outW||canvas.height!==outH){
    canvas.width=outW;canvas.height=outH;
    gl.viewport(0,0,outW,outH);
   }
   const texResized=texWidth!==texW||texHeight!==texH;
   if(texResized||(upload&&typeof gl.texSubImage2D!=='function')){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    texWidth=texW;texHeight=texH;
   }else if(upload){
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
   }
   const offsetY=view?view.offsetY:0;
   gl.uniform1f(viewScaleAt,texH>0?outH/texH:1);
   gl.uniform1f(shiftVAt,texH>0?(texH-outH-offsetY)/texH:0);
   gl.uniform1f(viewHAt,outH);
   gl.uniform1f(travelPxAt,travel);
   gl.uniform1f(tickPitchAt,view?.tickPitch??0);
   gl.uniform1f(tickOriginYAt,view?.tickOriginY??0);
   gl.uniform1f(halfGlyphAt,view?.halfGlyph??11);
   gl.uniform1f(labelMaxUAt,view?.labelMaxU??1);
   const bands=view?.hideBands;
   const hideCount=bands?Math.min(MAX_HIDE_BANDS,bands.length):0;
   gl.uniform1i(hideCountAt,hideCount);
   if(hideCount>0&&hideBandsAt&&typeof gl.uniform2fv==='function'){
    for(let i=0;i<hideCount;i++){hideBuf[i*2]=bands![i]![0];hideBuf[i*2+1]=bands![i]![1];}
    gl.uniform2fv(hideBandsAt,hideBuf);
   }
   gl.uniform1f(travelAt,texH>0?travel/texH:0);
   gl.uniform1f(weightAt,weight);
   gl.clear(gl.COLOR_BUFFER_BIT);
   gl.drawArrays(gl.TRIANGLES,0,3);
 };
 return {
  maxTextureSize,
  // A failure mid-frame (a lost context the event has not reported yet) stops the GPU pass rather than the chart.
  draw(source,travel,weight,upload=true,view){if(lost||!gl)return;try{paint(gl,source,travel,weight,upload,view);}catch{lost=true;}},
  clear(){if(lost||!gl)return;try{gl.clear(gl.COLOR_BUFFER_BIT);}catch{lost=true;}},
  dispose(){canvas.removeEventListener('webglcontextlost',onLost);if(!gl)return;gl.deleteTexture(texture);gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);gl=null;}};
}
