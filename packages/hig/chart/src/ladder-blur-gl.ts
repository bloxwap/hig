/**
 * The altimeter ladder's motion blur on the GPU (WebGL2). The ladder is drawn into its own 2D canvas each frame, as it always
 * was; this uploads that canvas as a texture and draws it into a WebGL2 canvas through a shader that averages `samples`
 * positions along the path the ladder took while the shutter was open, the way Motion+'s `motionBlur` blends poses. At rest
 * the shader returns the ladder untouched. `createLadderBlurGL` returns null where WebGL2 is missing or fails, and the chart
 * keeps its canvas-drawn copies.
 */
export interface LadderBlurGL {
 /** Draws `source` into the GPU canvas, smeared by `travel` device pixels (down positive) at `weight` (0 sharp, 1 full). */
 draw(source:HTMLCanvasElement,travel:number,weight:number):void;
 /** Frees the GPU objects. */
 dispose():void;
}
/** Positions averaged per pixel: Motion+'s default `quality`. */
export const LADDER_BLUR_SAMPLES=24;
const vertex=`#version 300 es
out vec2 uv;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const fragment=(samples:number)=>`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform float travel;
uniform float weight;
out vec4 color;
void main(){
 vec4 sharp=texture(source,uv);
 if(weight<=0.0){color=sharp;return;}
 // Content that moved down by travel was, during the shutter, at every point between here and travel above: so this pixel
 // shows the ladder from up to travel below it. The texture is flipped, so down is towards smaller v.
 vec4 sum=sharp;
 for(int i=1;i<${samples};i++){float t=float(i)/${(samples-1).toFixed(1)};sum+=texture(source,uv-vec2(0.0,travel*t));}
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
 const travelAt=gl.getUniformLocation(program,'travel'),weightAt=gl.getUniformLocation(program,'weight'),sourceAt=gl.getUniformLocation(program,'source');
 gl.uniform1i(sourceAt,0);
 let lost=false,texWidth=0,texHeight=0;
 const onLost=()=>{lost=true;};
 canvas.addEventListener('webglcontextlost',onLost);
 const paint=(gl:WebGL2RenderingContext,source:HTMLCanvasElement,travel:number,weight:number)=>{
   const resized=canvas.width!==source.width||canvas.height!==source.height;
   if(resized){
    canvas.width=source.width;canvas.height=source.height;
    gl.viewport(0,0,canvas.width,canvas.height);
   }
   if(resized||texWidth!==source.width||texHeight!==source.height||typeof gl.texSubImage2D!=='function'){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    texWidth=source.width;texHeight=source.height;
   }else{
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
   }
   gl.uniform1f(travelAt,source.height>0?travel/source.height:0);gl.uniform1f(weightAt,weight);
   gl.clear(gl.COLOR_BUFFER_BIT);
   gl.drawArrays(gl.TRIANGLES,0,3);
 };
 return {
  // A failure mid-frame (a lost context the event has not reported yet) stops the GPU pass rather than the chart.
  draw(source,travel,weight){if(lost||!gl)return;try{paint(gl,source,travel,weight);}catch{lost=true;}},
  dispose(){canvas.removeEventListener('webglcontextlost',onLost);if(!gl)return;gl.deleteTexture(texture);gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);gl=null;}};
}
