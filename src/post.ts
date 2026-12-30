// Extract bounded public lodging clues, never the whole caption or social profile.
const features = [
  /昭和|大正|复古|復古|古民家|町屋|町家/g,
  /睡魔|ねぶた|和室|榻榻米|日式庭院|传统木屋|傳統木屋/g,
  /温泉|溫泉|海景|山景|书店|書店|咖啡馆|咖啡館|居民区|住宅区/g,
];
export function postClues(scans:string[]){
  const places=new Set<string>(),hosts=new Set<string>(),traits=new Set<string>();
  for(const scan of scans){
    const lines=scan.normalize("NFKC").split(/\n+/)
      .map(line=>line.replace(/(\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu,"$1").trim())
      .filter(line=>line&&!/@|https?:|小红书号|微信|联系方式|电话|手机号|邮箱|订单号|验证码|\d{6}/iu.test(line));
    const body=lines.join("\n");
    if(!/民宿|住宿|旅馆|旅館|客栈|客棧|房东|房東|airbnb|guesthouse|homestay/iu.test(body))continue;
    for(const line of lines){
      const place=line.match(/^(?:#\s*|(?:住在|位于|位於|入住|在|打卡))?([\p{Script=Han}]{2,8}?)(?=的.{0,12}(?:民宿|住宿|旅馆|旅館|客栈|客棧)|\s*#\s*(?:民宿|住宿)|(?:民宿|旅馆|旅館)推荐)/u)?.[1];
      if(place&&!/我|喜欢|这家|這家|发现|推荐|分享|便宜|好看|宝藏|最爱|居民区|住宅区|超赞|入住/.test(place))places.add(place);
      const host=line.match(/(?:房东|房東|屋主|hosted by|our host|stay with)\s*[:：]?\s*([A-Za-zÀ-ÖØ-öø-ÿ]{2,24})(?![\w@.-])/iu)?.[1];
      if(host&&!/^(?:is|was|and|our|who|the|has|here|airbnb)$/i.test(host))hosts.add(host);
      const name=line.match(/(?:民宿名(?:称|字)?|民宿叫|住宿名称|房源名(?:称)?|listing name|property name)\s*[:：]?\s*[「『“"]?([\p{L}][\p{L}\p{M} '-]{1,40})(?=[」』”"。,，!！]|$)/iu)?.[1];
      if(name)places.add(name.trim());
      const city=line.match(/(?:[Aa]irbnb|[Gg]uesthouse|[Hh]omestay) in (\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)?)/u)?.[1];
      if(city)places.add(city);
    }
    for(const pattern of features)for(const term of body.match(pattern)||[])traits.add(term);
  }
  if(!places.size&&!hosts.size)return "";
  return [...Array.from(places).slice(0,3),...Array.from(hosts).slice(0,2),...Array.from(traits).slice(0,4)].join(" ").slice(0,120);
}
