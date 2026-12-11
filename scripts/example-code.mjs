import {exampleState} from './example-state.mjs';
import {readFileSync} from 'node:fs';
const manifest=JSON.parse(readFileSync('planning/examples.json','utf8'));
export function exampleCode(name,platform='react',density='comfortable',state='default'){
 const example=manifest.examples.find(e=>e.name===name);if(!example)throw Error('Unknown example');
 // A state may carry its own example (`variants[state]`); otherwise every state shares the entry's `web` / `native` body.
 const body=(example.variants?.[state]??example)[platform==='react'?'web':'native'];
 // The build generator supplies symbol entry maps, source is authoritative.
 const mapping=JSON.parse(readFileSync('planning/example-symbols.json','utf8'))[platform];
 const {lines,used}=exampleState('case "example":return '+body+';',platform,state);
 const needed=new Set([...body.matchAll(/C\.([A-Za-z]\w*)/g)].map(m=>m[1]));needed.add('HIGProvider');needed.add('Stack');if(used.has('message'))needed.add('Text');
 const usesColors=/\bcolors\.\w+/.test(body);if(usesColors)needed.add('useColors');
 // An example that raises a toast is only complete with the host that draws it, mounted once beside the screen.
 const toaster=needed.has('toast');if(toaster)needed.add('Toaster');
 // A native sheet draws in the host mounted once around the screen.
 const gesture=platform==='native'&&['GestureSheet','LoginBlock'].includes(name);if(gesture)needed.add('GestureSheetHost');
 const grouped={};for(const symbol of needed){const entry=mapping[symbol];if(!entry)throw Error(`Missing ${platform} export ${symbol}`);(grouped[entry]??=[]).push(symbol);}
 // An entry is either a subpath of @bloxwap/hig/<platform> or a full package name (AltimeterChart lives in @bloxwap/hig/chart, #96).
 const imports=Object.entries(grouped).map(([entry,symbols])=>`import {${symbols.join(',')}} from '${entry.startsWith('@')?entry:`@bloxwap/hig/${platform}/${entry}`}';`).join('\n');
 const toastPosition=name==='Toaster'&&["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"].includes(state)?state:'bottom-center';
 const message=used.has('message')?'\n      {message && <Text>{message}</Text>}':'';
 const screen=`<Stack>\n      ${body.replaceAll('C.','')}${message}\n    </Stack>`;
 const content=`<HIGProvider density=${JSON.stringify(platform==='native'?'comfortable':density)}>\n    ${gesture?`<GestureSheetHost>${screen}</GestureSheetHost>`:screen}${toaster?`<Toaster position="${toastPosition}"/>` :''}\n  </HIGProvider>`;
 // The native Toaster reads the finger and the safe area, so its sample shows the two roots it needs.
 const roots=platform==='native'&&toaster;
 const tree=gesture||roots?`<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider>${content}</SafeAreaProvider></GestureHandlerRootView>`:content;
 const hooks=['useState','useRef'].filter(hook=>lines.includes(hook));
 return `import React${hooks.length?', { '+hooks.join(', ')+' }':''} from 'react';\n${lines.includes('typeof View')||body.includes('<View')?"import {View} from 'react-native';\n":''}${gesture||roots?"import {GestureHandlerRootView} from 'react-native-gesture-handler';\nimport {SafeAreaProvider} from 'react-native-safe-area-context';\n":''}${imports}\n${platform==='react'?"import '@bloxwap/hig/tokens/css';\nimport '@bloxwap/hig/react/css';":''}
export default function Example(){
${lines?lines.split('\n').map(line=>'  '+line).join('\n')+'\n':''}  return ${tree};
}`;
}
export const examples=manifest.examples;
