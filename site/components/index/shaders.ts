/* Two passes. PICTURE draws what is being broadcast (photo, tape, swirl, static, the channel change) into a
   1280x960 texture. SET lays that picture on the glass of the rendered television and lights the room with it. */

export const VERT = `#version 300 es
out vec2 v;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); v=p; gl_Position=vec4(p*2.-1.,0,1); }`;

const HASH = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }`;

export const PICTURE = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D uA,uB,uType,uA0,uType0;
uniform vec4 uRA,uRB,uRA0;       // crop: offset.xy, scale.xy
uniform float uX;                // crossfade A to B
uniform int uKind,uKind0;        // 0 picture, 1 swirl, 2 scrambled, 3 plain picture without type shade
uniform float uT,uP,uDir,uSeed,uZoomA,uZoomB;
${HASH}
vec3 swirl(vec2 q){
  vec2 ss=vec2(4.,3.); float L=length(ss);
  vec2 uv=(q-.5)*ss/L; float len=length(uv); float sp=uT*-.4+302.2;
  float a=atan(uv.y,uv.x)+sp-20.*(.25*len+.75);
  uv=vec2(len*cos(a),len*sin(a))*30.; sp=uT*7.;
  vec2 w=vec2(uv.x+uv.y);
  for(int i=0;i<5;i++){ w+=sin(max(uv.x,uv.y))+uv; uv+=.5*vec2(cos(5.1123314+.353*w.y+sp*.131121),sin(w.x-.113*sp)); uv-=cos(uv.x+uv.y)-sin(uv.x*.711-uv.y); }
  float cm=.25*3.5+.125+1.2; float pr=min(2.,length(uv)*.035*cm);
  float c1=max(0.,1.-cm*abs(1.-pr)),c2=max(0.,1.-cm*abs(pr)),c3=1.-min(1.,c1+c2);
  float li=.2*max(c1*5.-4.,0.)+.4*max(c2*5.-4.,0.);
  vec3 A=vec3(.737,.353,.235),B=vec3(.184,.431,.4),C=vec3(.09,.071,.063);
  return (.3/3.5)*A+(1.-.3/3.5)*(A*c1+B*c2+C*c3)+li;
}
float snow(vec2 q){
  float f=mod(floor(uT*26.),61.);
  vec2 g=vec2(300.,232.);
  vec2 c=floor(q*g);
  float n=h21(c+vec2(f*7.,f*3.)+uSeed);
  // the beam smears each speck sideways
  float m=h21(vec2(floor(c.x/3.),c.y)+f*9.7);
  float line=h21(vec2(c.y,f));
  float s=pow(mix(n,m,.42),1.7);
  return s*(.72+.35*line);
}
vec2 crop(vec2 q,vec4 r,float z){ return r.xy+((q-.5)/z+.5)*r.zw; }
vec3 shade(vec3 p,vec2 q){ // keeps the title readable on any photo
  float b=smoothstep(.30,.86,q.y);
  return mix(p,p*vec3(.13,.14,.17),b*.88);
}
vec3 scr(vec2 q){ // a signal that will not lock
  float row=floor(q.y*46.); float t=mod(floor(uT*2.),61.);
  float j=(h21(vec2(row,t))-.5)*.5*step(.55,h21(vec2(row*.7,t+3.)));
  float x=q.x+j+.05*sin(q.y*9.+uT*.6);
  float bars=smoothstep(.25,.75,.5+.5*sin((x*2.+q.y*.6)*6.283));
  vec3 c=mix(vec3(.035,.03,.035),vec3(.48,.17,.06),bars*.62);
  c+=snow(q)*vec3(.26,.22,.2);
  return c;
}
vec3 pic(vec2 q){
  if(uKind==1) return swirl(q);
  if(uKind==2) return scr(q);
  vec3 a=texture(uA,crop(q,uRA,uZoomA)).rgb;
  if(uX>0.) a=mix(a,texture(uB,crop(q,uRB,uZoomB)).rgb,uX);
  return a;
}
void main(){
  vec2 q=vec2(v.x,1.-v.y);
  // uP: 0 leaving the old channel, .5 all snow, 1 tuned
  if(uP>=1.){
    vec3 c=pic(q); if(uKind!=3) c=shade(c,q);
    vec4 t=texture(uType,q); o=vec4(c*(1.-t.a)+t.rgb,1.); return;
  }
  float out_=smoothstep(0.,.22,uP), in_=smoothstep(.42,1.,uP);
  float amt=uP<.42?out_:1.-smoothstep(.46,.92,uP);
  float roll=uP<.42? uDir*pow(uP/.42,2.)*.9 : -uDir*pow(1.-in_,2.6)*1.25;
  float tear=amt*amt*.16;
  float row=floor(q.y*60.), f=mod(floor(uT*24.),61.);
  vec2 k=q; k.y+=roll; k.x+=(h21(vec2(row,f))-.5)*tear+sin(q.y*13.+uT*30.)*tear*.22;
  float y=fract(k.y); float bar=smoothstep(.0,.035,y)*smoothstep(1.,.965,y);
  vec2 kk=vec2(clamp(k.x,0.,1.),y);
  float e=amt*.02;
  vec3 c;
  if(uP<.42){
    c=uKind0==0||uKind0==3?texture(uA0,crop(kk,uRA0,1.)).rgb:vec3(.12,.1,.1);
    if(uKind0!=3) c=shade(c,kk);
    vec4 t=texture(uType0,kk); c=c*(1.-t.a)+t.rgb;
  } else {
    c=vec3(pic(kk+vec2(e,0)).r,pic(kk).g,pic(kk-vec2(e,0)).b);
    if(uKind!=3) c=shade(c,kk);
    vec4 t=vec4(texture(uType,kk+vec2(e,0)).r,texture(uType,kk).g,texture(uType,kk-vec2(e,0)).b,texture(uType,kk).a);
    c=c*(1.-t.a)+t.rgb;
  }
  c*=bar;
  vec3 n=snow(q+vec2(0,roll*.2))*vec3(.80,.90,1.);
  o=vec4(mix(c,n,amt*.94),1.);
}`;

export const MEAN = `#version 300 es
precision highp float;
in vec2 v; out vec4 o; uniform sampler2D uPic; uniform float uK;
void main(){ o=vec4(textureLod(uPic,vec2(.5),12.).rgb,uK); }`;

export const SET = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D uAmb,uGlow,uMask,uKnob,uPic,uMean,uDigits;
uniform vec2 uRes; uniform vec3 uCam; uniform float uDpr,uDim,uFade,uOn,uLines,uGlowMax,uAmbMax;
uniform mat3 uH,uHD;
uniform vec3 uKn;       // knob centre and half size
uniform vec3 uKnF;      // two frames of the dial and the blend between them
${HASH}
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
vec2 frame(float f,vec2 q){ return (vec2(mod(f,5.),floor(f/5.))+q)/vec2(5.,8.); }
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 d=(px/uDpr-uCam.yz)/uCam.x;
  vec2 uv=d/vec2(2000.,1180.);
  vec3 A=lin(texture(uAmb,uv).rgb)*uAmbMax, G=lin(texture(uGlow,uv).rgb)*uGlowMax;
  float M=texture(uMask,uv).r;
  vec2 kq=(d-uKn.xy)/uKn.z*.5+.5;
  float kr=length(kq-.5);
  if(kr<.47){
    float w=smoothstep(.47,.43,kr);
    vec3 ka=mix(lin(texture(uKnob,frame(uKnF.x,kq)).rgb),lin(texture(uKnob,frame(uKnF.y,kq)).rgb),uKnF.z)*uAmbMax;
    vec3 kg=mix(lin(texture(uKnob,frame(uKnF.x+20.,kq)).rgb),lin(texture(uKnob,frame(uKnF.y+20.,kq)).rgb),uKnF.z)*uGlowMax;
    A=mix(A,ka,w); G=mix(G,kg,w);
  }
  vec3 mean=lin(texture(uMean,vec2(.5)).rgb);
  float ml=max(max(mean.r,mean.g),max(mean.b,1e-4));
  // a dim programme still lights the room a little; a bright one does not flood it
  vec3 tint=mean/ml*(.12+1.75*pow(ml,.62))*uOn;
  vec3 hq=uH*vec3(d,1.); vec2 q=hq.xy/hq.z; vec2 c=q-.5;
  vec3 col=A*1.12+G*tint*(1.-uDim*.8);
  float dist=length(max(abs(c)-.485,0.));
  vec3 halo=lin(textureLod(uPic,vec2(clamp(q.x,.04,.96),1.-clamp(q.y,.04,.96)),6.).rgb);
  col+=halo*exp(-dist*11.)*.05*(1.-M)*uOn;
  if(M>0.002){
    float r2=dot(c,c);
    vec2 b=.5+c*(.94+.13*r2);
    vec2 s=vec2(b.x,1.-b.y);
    vec2 fr=vec2(c.x,-c.y)*r2*.0085;
    vec3 p=vec3(texture(uPic,s+fr).r,texture(uPic,s).g,texture(uPic,s-fr).b);
    p=lin(p);
    vec3 bl=lin(textureLod(uPic,s,2.6).rgb)*.35+lin(textureLod(uPic,s,4.2).rgb)*.4+lin(textureLod(uPic,s,5.6).rgb)*.25;
    float ln=.5+.5*cos(b.y*uLines*6.2832);
    float lum=dot(p,vec3(.3,.6,.1));
    float sl=mix(1.,.62+.62*ln,mix(.62,.28,smoothstep(.1,.8,lum)));
    p*=sl;
    float tri=mod(floor(px.x),3.);
    p*=.94+.18*vec3(tri==0.,tri==1.,tri==2.);
    vec3 pict=p*1.22+bl*.42;
    vec3 rest=vec3(.0042,.0125,.0235)*(1.35-1.5*r2)*(.9+.1*ln);
    pict=mix(pict,rest*1.0,uDim);
    vec2 ed=smoothstep(vec2(.5),vec2(.462),abs(c));
    float vig=mix(1.,1.-1.05*r2,1.-uDim*.5)*mix(.25,1.,ed.x*ed.y);
    // the room on the glass: a soft pane of moonlight high on the left
    vec2 g=(c-vec2(-.30,-.31))*mat2(1.,.10,-.13,1.); g*=1.+.5*r2;
    vec2 pn=smoothstep(vec2(.105,.12),vec2(.085,.095),abs(g))*smoothstep(vec2(.002),vec2(.012),abs(g));
    vec3 refl=vec3(.33,.55,.9)*pn.x*pn.y*.020*(1.-uDim);
    col=mix(col,A*.8+pict*vig*uOn+refl,M);
  }
  vec3 dq=uHD*vec3(d,1.); vec2 e=dq.xy/dq.z;
  if(e.x>0.&&e.x<1.&&e.y>0.&&e.y<1.){
    vec2 es=vec2(e.x,e.y);
    vec3 dg=lin(texture(uDigits,es).rgb)*1.25+lin(textureLod(uDigits,es,3.5).rgb)*.6;
    col+=dg*uOn;
  }
  col=col/(1.+col*.22);
  col=mix(12.92*col,1.055*pow(max(col,0.),vec3(1./2.4))-.055,step(.0031308,col));
  // the night is navy, never black
  col+=vec3(.020,.044,.080)*exp(-dot(col,vec3(.3,.6,.1))*13.)*(1.-M);
  // the bottom of the picture goes into the page
  float fb=smoothstep(uRes.y/uDpr-uFade,uRes.y/uDpr,px.y/uDpr)*step(1.,uFade);
  col=mix(col,vec3(11.,26.,46.)/255.,fb);
  col+=(h21(floor(px)*.731)+h21(floor(px)*1.37+7.)-1.)*.011;
  o=vec4(col,1.);
}`;
