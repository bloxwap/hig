const React=require('react');
const {create,act}=require('react-test-renderer');
const {FlatList,Text}=require('react-native');
const {LiveStreamChatBlock}=require('../../packages/hig/native/src/live-stream-chat-block');
const {HIGProvider}=require('../../packages/hig/native/src/provider');
const {AvatarFrame}=require('../../packages/hig/native/src/avatar-frame');
const {IconButton}=require('../../packages/hig/native/src/button');
it('lists each line with its sender, source and photo, and gives the host the close press',()=>{
 const onClose=jest.fn();
 const messages=[{id:'1',username:'mira',source:'Twitch',text:'gm'},{id:'2',username:'okto',source:'Kick',text:'long or short?',avatarUrl:'https://example.org/okto.png'}];
 const block=props=>React.createElement(HIGProvider,null,React.createElement(LiveStreamChatBlock,{title:'Chat',emptyLabel:'No messages yet',onClose,...props}));
 let root;
 act(()=>{root=create(block({messages:[]}));});
 const words=()=>root.root.findAllByType(Text).map(node=>node.props.children).filter(child=>typeof child==='string');
 try{
  expect(words()).toContain('No messages yet');
  act(()=>root.update(block({messages})));
  expect(words()).toEqual(expect.arrayContaining(['mira','Twitch','gm','okto','Kick','long or short?']));
  expect(words()).not.toContain('No messages yet');
  expect(root.root.findAllByType(AvatarFrame).map(node=>node.props.source)).toEqual([undefined,{uri:'https://example.org/okto.png'}]);
  expect(root.root.findByType(FlatList).props.accessibilityLabel).toBe('Chat');
  act(()=>root.root.findByType(IconButton).props.onPress());
  expect(onClose).toHaveBeenCalledTimes(1);
 }finally{act(()=>root.unmount());}
});
 it('treats Object.prototype property names in platform as unknown sources',()=>{
 const Svg=require('react-native-svg');
 let root;
 act(()=>{root=create(React.createElement(HIGProvider,null,React.createElement(LiveStreamChatBlock,{title:'Chat',emptyLabel:'None',messages:[
  {id:'1',username:'a',source:'ProtoSrc',platform:'__proto__',text:'hi'},
  {id:'2',username:'b',source:'CtorSrc',platform:'constructor',text:'hi'},
  {id:'3',username:'c',source:'ToStrSrc',platform:'toString',text:'hi'},
 ]})));});
 try{
  const words=root.root.findAllByType(Text).map(node=>node.props.children).filter(child=>typeof child==='string');
  expect(words).toEqual(expect.arrayContaining(['ProtoSrc','CtorSrc','ToStrSrc']));
  expect(root.root.findAllByType(Svg.Path)).toHaveLength(0);
 }finally{act(()=>root.unmount());}
});
it('draws a long message without a line limit',()=>{
 const text='Watching the funding rate flip negative while open interest keeps climbing.';
 let root;
 act(()=>{root=create(React.createElement(HIGProvider,null,React.createElement(LiveStreamChatBlock,{title:'Chat',emptyLabel:'None',messages:[{id:'1',username:'a',source:'Twitch',text}]})));});
 try{
  const nodes=root.root.findAll(node=>typeof node.type!=='string'&&node.props.children===text);
  expect(nodes.length).toBeGreaterThan(0);
  for(const node of nodes)expect(node.props.numberOfLines).toBeUndefined();
 }finally{act(()=>root.unmount());}
});
it('lands on the real end, offers Scroll to bottom whenever it is short of the end, and glides back on press',()=>{
 const {Button}=require('../../packages/hig/native/src/button');
 const messages=[{id:'1',username:'a',source:'Twitch',text:'gm'},{id:'2',username:'b',source:'Kick',text:'gn'}];
 const block=reducedMotion=>React.createElement(HIGProvider,{reducedMotion},React.createElement(LiveStreamChatBlock,{title:'Chat',emptyLabel:'None',messages}));
 let root;
 act(()=>{root=create(block(false));});
 try{
  const list=()=>root.root.findByType(FlatList);
  const scrollToOffset=jest.fn();
  list().instance.scrollToOffset=scrollToOffset;
  const at=y=>({nativeEvent:{contentSize:{height:1000},contentOffset:{y},layoutMeasurement:{height:400}}});
  const button=()=>root.root.findAllByType(Button);
  // Opening: the viewport and the content measure in, and each lands on the real end (1000 - 400).
  act(()=>list().props.onLayout({nativeEvent:{layout:{height:400}}}));
  act(()=>list().props.onContentSizeChange(0,1000));
  expect(scrollToOffset).toHaveBeenLastCalledWith({offset:600,animated:false});
  expect(button()).toHaveLength(0);
  // A list that ends up short of the end without the reader (a late-measuring row) still offers the way down.
  act(()=>list().props.onScroll(at(500)));
  expect(button()).toHaveLength(1);
  act(()=>list().props.onScroll(at(600)));
  expect(button()).toHaveLength(0);
  // The reader scrolls back: the button shows as soon as the list is short of the end, before the finger lifts.
  act(()=>{list().props.onScrollBeginDrag();list().props.onScroll(at(300));});
  expect(button()).toHaveLength(1);
  expect(button()[0].props.intent).toBe('secondary');
  expect(button()[0].props.fullWidth).toBe(true);
  expect(button()[0].props.children).toBe('Scroll to bottom');
  act(()=>list().props.onScrollEndDrag(at(200)));
  // New lines while scrolled back keep the place and the button.
  scrollToOffset.mockClear();
  act(()=>list().props.onContentSizeChange(0,1100));
  expect(scrollToOffset).not.toHaveBeenCalled();
  expect(button()).toHaveLength(1);
  act(()=>button()[0].props.onPress());
  expect(scrollToOffset).toHaveBeenLastCalledWith({offset:700,animated:true});
  expect(button()).toHaveLength(0);
  // Following again: the next line lands on the new end.
  act(()=>list().props.onContentSizeChange(0,1200));
  expect(scrollToOffset).toHaveBeenLastCalledWith({offset:800,animated:false});
  // Dragging back to within the slack of the end hides it without a press.
  act(()=>{list().props.onScrollBeginDrag();list().props.onScrollEndDrag({nativeEvent:{contentSize:{height:1200},contentOffset:{y:300},layoutMeasurement:{height:400}}});});
  expect(button()).toHaveLength(1);
  act(()=>list().props.onMomentumScrollEnd({nativeEvent:{contentSize:{height:1200},contentOffset:{y:790},layoutMeasurement:{height:400}}}));
  expect(button()).toHaveLength(0);
  // Under reduced motion the press jumps instead.
  act(()=>root.update(block(true)));
  list().instance.scrollToOffset=scrollToOffset;
  act(()=>{list().props.onScrollBeginDrag();list().props.onScrollEndDrag({nativeEvent:{contentSize:{height:1200},contentOffset:{y:100},layoutMeasurement:{height:400}}});});
  act(()=>button()[0].props.onPress());
  expect(scrollToOffset).toHaveBeenLastCalledWith({offset:800,animated:false});
 }finally{act(()=>root.unmount());}
});
