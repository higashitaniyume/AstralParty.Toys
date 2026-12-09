using System.IO;
using System.Text.Json;
namespace AstralParty.Toys.Services.Skins;
public sealed record CharacterImageTarget(int Width,int Height,string Asset,bool Verified);
public static class CharacterImageSize
{
    private static readonly Dictionary<string,int[]> Sizes = ReadSizes();
    private static Dictionary<string,int[]> ReadSizes()
    {
        using var stream=typeof(CharacterImageSize).Assembly.GetManifestResourceStream("AstralParty.Toys.CharacterImageSizes.json")!;
        return JsonSerializer.Deserialize<Dictionary<string,int[]>>(stream)!;
    }
    public static Dictionary<string,CharacterImageTarget> ResolveSlots(GameProtocolContext protocol,string data,int heroId,int skinItemId)
    {
        var map=new Dictionary<string,CharacterImageTarget>(StringComparer.Ordinal);
        string charPath=Path.Combine(data,"Character.bin");
        string skinPath=Path.Combine(data,"Skin.bin");
        if(!File.Exists(charPath)||!File.Exists(skinPath))return map;
        try
        {
            var characters=protocol.Decode("CharacterConfigure",File.ReadAllBytes(charPath));
            var config=protocol.Decode("SkinConfigure",File.ReadAllBytes(skinPath));
            var heroes=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(characters,"Infos")),"Id");
            var paintings=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(config,"StandingPaintings")),"Id");
            var probe=new CharacterSkinManifest{HeroId=heroId,SkinItemId=skinItemId};
            foreach(var slot in CharacterSkinRules.ImageSlots)
            {
                var target=ResolveFromDecoded(heroes,paintings,probe,slot,throwOnMissing:false);
                if(target!=null&&!string.IsNullOrEmpty(target.Asset))map[slot]=target;
            }
            var defaultSkin=ResolveSkinItem(heroes,paintings,probe);
            if(defaultSkin!=null)
            {
                string levelUp=ReflectionValue.Text(defaultSkin,"CharacterLevelUp");
                if(!string.IsNullOrEmpty(levelUp))
                    map["CharacterLevelUp"]=Sizes.TryGetValue(levelUp,out var lvSize)
                        ? new(lvSize[0],lvSize[1],levelUp,true)
                        : new(1024,1024,levelUp,false);
            }
        }
        catch{}
        return map;
    }

    public static CharacterImageTarget ResolveAsset(string assetName,string? slot=null)
    {
        if(!string.IsNullOrWhiteSpace(assetName)&&Sizes.TryGetValue(assetName,out var assetSize))
            return new(assetSize[0],assetSize[1],assetName,true);
        return string.Equals(slot,"CharacterMap",StringComparison.Ordinal)
            ? new(200,200,assetName,false)
            : new(1024,1024,assetName,false);
    }

    public static CharacterImageTarget Resolve(GameProtocolContext protocol,string data,CharacterSkinManifest manifest,string slot)
    {
        if(slot.StartsWith("asset:",StringComparison.Ordinal))
        {
            string assetName=slot["asset:".Length..];
            if(Sizes.TryGetValue(assetName,out var assetSize))return new(assetSize[0],assetSize[1],assetName,true);
            return new(1024,1024,assetName,false);
        }
        var characters=protocol.Decode("CharacterConfigure",File.ReadAllBytes(Path.Combine(data,"Character.bin")));
        var config=protocol.Decode("SkinConfigure",File.ReadAllBytes(Path.Combine(data,"Skin.bin")));
        var heroes=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(characters,"Infos")),"Id");
        var paintings=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(config,"StandingPaintings")),"Id");
        return ResolveFromDecoded(heroes,paintings,manifest,slot,throwOnMissing:true)!;
    }

    /// <summary>批量解析各皮肤包对应的各图片槽位游戏原版目标尺寸。</summary>
    public static Dictionary<string,Dictionary<string,CharacterImageTarget>> ResolveForProfiles(GameProtocolContext protocol,string data,IEnumerable<CharacterSkinProfile> profiles)
    {
        var result=new Dictionary<string,Dictionary<string,CharacterImageTarget>>(StringComparer.Ordinal);
        string charPath=Path.Combine(data,"Character.bin");
        string skinPath=Path.Combine(data,"Skin.bin");
        if(!File.Exists(charPath)||!File.Exists(skinPath))return result;

        Dictionary<int,object> heroes;
        Dictionary<int,object> paintings;
        try
        {
            var characters=protocol.Decode("CharacterConfigure",File.ReadAllBytes(charPath));
            var config=protocol.Decode("SkinConfigure",File.ReadAllBytes(skinPath));
            heroes=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(characters,"Infos")),"Id");
            paintings=IndexByInt(ReflectionValue.Items(ReflectionValue.Get(config,"StandingPaintings")),"Id");
        }
        catch{return result;}

        foreach(var profile in profiles)
        {
            if(profile.Error!=null)continue;
            var map=new Dictionary<string,CharacterImageTarget>(StringComparer.Ordinal);
            foreach(var slot in CharacterSkinRules.ImageSlots)
            {
                var target=ResolveFromDecoded(heroes,paintings,profile.Manifest,slot,throwOnMissing:false);
                if(target!=null)map[slot]=target;
            }
            var defaultSkin=ResolveSkinItem(heroes,paintings,profile.Manifest);
            if(defaultSkin!=null)
            {
                string levelUp=ReflectionValue.Text(defaultSkin,"CharacterLevelUp");
                if(!string.IsNullOrEmpty(levelUp))
                {
                    string assetKey="asset:"+levelUp;
                    if(!map.ContainsKey(assetKey))
                    {
                        map[assetKey]=Sizes.TryGetValue(levelUp,out var levelSize)
                            ? new(levelSize[0],levelSize[1],levelUp,true)
                            : new(1024,1024,levelUp,false);
                    }
                }
            }
            if(profile.Manifest.Images!=null)
            {
                foreach(var key in profile.Manifest.Images.Keys)
                {
                    if(!key.StartsWith("asset:",StringComparison.Ordinal)||map.ContainsKey(key))continue;
                    string assetName=key.Substring("asset:".Length);
                    if(Sizes.TryGetValue(assetName,out var size))
                        map[key]=new(size[0],size[1],assetName,true);
                }
            }
            result[profile.Id]=map;
        }
        return result;
    }

    private static Dictionary<int,object> IndexByInt(IEnumerable<object> items,string property)
    {
        var dict=new Dictionary<int,object>();
        foreach(var item in items)
        {
            int id=ReflectionValue.Int(item,property);
            if(id!=0&&!dict.ContainsKey(id))dict[id]=item;
        }
        return dict;
    }

    private static object? ResolveSkinItem(Dictionary<int,object> heroes,Dictionary<int,object> paintings,CharacterSkinManifest manifest)
    {
        if(!heroes.TryGetValue(manifest.HeroId,out var hero))return null;
        paintings.TryGetValue(ReflectionValue.Int(hero,"StandingPainting"),out var group);
        var skins=group==null?Array.Empty<object>():ReflectionValue.Items(ReflectionValue.Get(group,"SkinStandingPaintingConfigureItems")).ToArray();
        if(manifest.SkinItemId!=0)return skins.FirstOrDefault(x=>ReflectionValue.Int(x,"ItemID")==manifest.SkinItemId);
        return skins.FirstOrDefault(x=>ReflectionValue.Int(x,"ItemID")==100000000+manifest.HeroId*1000+1)??skins.FirstOrDefault();
    }

    private static CharacterImageTarget? ResolveFromDecoded(Dictionary<int,object> heroes,Dictionary<int,object> paintings,CharacterSkinManifest manifest,string slot,bool throwOnMissing)
    {
        if(!heroes.TryGetValue(manifest.HeroId,out var hero))
        {
            if(throwOnMissing)throw new InvalidOperationException("角色不存在");
            return null;
        }
        string asset="";
        if(slot=="CharacterMap") asset=ReflectionValue.Text(hero,"CharacterMap");
        else
        {
            paintings.TryGetValue(ReflectionValue.Int(hero,"StandingPainting"),out var group);
            var skins=group==null?Array.Empty<object>():ReflectionValue.Items(ReflectionValue.Get(group,"SkinStandingPaintingConfigureItems")).ToArray();
            var skin=manifest.SkinItemId==0?skins.FirstOrDefault():skins.FirstOrDefault(x=>ReflectionValue.Int(x,"ItemID")==manifest.SkinItemId);
            if(skin==null)
            {
                if(throwOnMissing)throw new InvalidOperationException("原皮肤不存在");
                return null;
            }
            if(slot.StartsWith("Bust")||slot.StartsWith("SfwBust"))
            {
                var bust=ReflectionValue.Items(ReflectionValue.Get(skin,slot.StartsWith("Sfw")?"SfwBust":"Bust")).Select(x=>x.ToString()??"").ToArray();
                int index=slot.EndsWith('1')?1:0;asset=index<bust.Length?bust[index]:"";
            }
            else asset=ReflectionValue.Text(skin,slot);
            if(string.IsNullOrEmpty(asset)&&slot.StartsWith("InGameCharacter")) asset=ReflectionValue.Text(skin,slot.EndsWith("SFW")?"SfwCharacter":"Character");
        }
        if(Sizes.TryGetValue(asset,out var size))return new(size[0],size[1],asset,true);
        // Unknown resources use explicit bounded presets, never pretend these are the game's original size.
        return slot=="CharacterMap"?new(200,200,asset,false):new(1024,1024,asset,false);
    }
}
