using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
namespace AstralParty.Toys.Services.Skins;
internal sealed class CharacterBundleCatalog
{
    readonly JsonDocument document;
    readonly List<(string? Key,int[] Entries)> buckets=[];
    readonly (int InternalId, int DependencyBucket)[] entries;
    readonly Dictionary<string,List<string>> files=new(StringComparer.OrdinalIgnoreCase);
    public string CatalogPath {get;}

    /// <summary>定位当前游戏目录下的 <c>com.unity.addressables</c> 缓存目录（优先 <c>*_Data\com.unity.addressables</c>）。</summary>
    public static string DefaultTemplateCacheDirectory(string game)
    {
        if (string.IsNullOrWhiteSpace(game)) return "";
        string fullGame = Path.GetFullPath(game.Trim());
        string? dataDir = AccountProfileService.FindDataDirectory(fullGame);
        if (dataDir is null && Directory.Exists(fullGame))
        {
            dataDir = Directory.EnumerateDirectories(fullGame, "*_Data", SearchOption.TopDirectoryOnly).FirstOrDefault();
        }
        if (!string.IsNullOrEmpty(dataDir))
        {
            string dataAa = Path.Combine(dataDir, "com.unity.addressables");
            if (Directory.Exists(dataAa)) return dataAa;
        }
        string rootAa = Path.Combine(fullGame, "com.unity.addressables");
        if (Directory.Exists(rootAa)) return rootAa;
        return !string.IsNullOrEmpty(dataDir)
            ? Path.Combine(dataDir, "com.unity.addressables")
            : rootAa;
    }

    public CharacterBundleCatalog(string game,string cache,CancellationToken cancellationToken=default)
    {
        // Unity 2022 also ships preloaded Addressables under *_Data/com.unity.addressables,
        // while catalog_*.json may remain under %USERPROFILE%\AppData\LocalLow\<company>\<product>\com.unity.addressables.
        var dataRoots=Directory.Exists(game)
            ? Directory.GetDirectories(game,"*_Data").SelectMany(x=>new[]{Path.Combine(x,"StreamingAssets","aa"),Path.Combine(x,"com.unity.addressables")})
            : Array.Empty<string>();
        var rootCandidates=dataRoots.ToList();
        if(!string.IsNullOrWhiteSpace(game)) rootCandidates.Add(Path.Combine(game,"com.unity.addressables"));
        if(!string.IsNullOrWhiteSpace(cache)) rootCandidates.Add(cache);
        if(Directory.Exists(game)&&AccountProfileService.TryReadAppInfo(game,out var company,out var product))
        {
            var low=AccountProfileService.LocalLowRoot();
            if(!string.IsNullOrWhiteSpace(low)) rootCandidates.Add(Path.Combine(low,company,product,"com.unity.addressables"));
        }
        var roots=rootCandidates.Where(Directory.Exists).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        CatalogPath=roots.SelectMany(x=>Directory.EnumerateFiles(x,"catalog*.json",SearchOption.AllDirectories)).OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault()??throw new InvalidOperationException("未找到 Addressables JSON catalog，请先启动游戏完成资源更新");
        document=JsonDocument.Parse(File.ReadAllText(CatalogPath));var d=document.RootElement;
        var kd=Convert.FromBase64String(d.GetProperty("m_KeyDataString").GetString()!);var bd=Convert.FromBase64String(d.GetProperty("m_BucketDataString").GetString()!);var ed=Convert.FromBase64String(d.GetProperty("m_EntryDataString").GetString()!);
        int p=4;for(int i=0;i<BitConverter.ToInt32(bd,0);i++)
        {
            int offset=BitConverter.ToInt32(bd,p),count=BitConverter.ToInt32(bd,p+4);p+=8;
            var indexes=new int[count];for(int j=0;j<count;j++){indexes[j]=BitConverter.ToInt32(bd,p);p+=4;}
            byte type=kd[offset];string? key=null;if(type is 0 or 1){int length=BitConverter.ToInt32(kd,offset+1);key=(type==0?Encoding.ASCII:Encoding.Unicode).GetString(kd,offset+5,length);}buckets.Add((key,indexes));
        }
        // Addressables 每行包含 7 个 int。解析资源只需要第 1、3 列，避免为每行创建独立的数组。
        const int rowSize = 7 * sizeof(int);
        int entryCount = BitConverter.ToInt32(ed, 0);
        ArgumentOutOfRangeException.ThrowIfNegative(entryCount, "count");
        // 先检查整行长度。截断时读取第一个不完整的 int，保留旧解析器的异常类型和提示。
        if (entryCount > (ed.Length - sizeof(int)) / rowSize)
            _ = BitConverter.ToInt32(ed, ed.Length - ed.Length % sizeof(int));
        entries = new (int InternalId, int DependencyBucket)[entryCount];
        for (int i = 0; i < entries.Length; i++)
        {
            int offset = sizeof(int) + i * rowSize;
            entries[i] = (BitConverter.ToInt32(ed, offset), BitConverter.ToInt32(ed, offset + 2 * sizeof(int)));
        }
        foreach(var root in roots)
        foreach(var file in Directory.EnumerateFiles(root,"*",SearchOption.AllDirectories).Where(x=>x.EndsWith(".bundle",StringComparison.OrdinalIgnoreCase)||Path.GetFileName(x)=="__data"))
        foreach(Match hash in Regex.Matches(file,"[a-fA-F0-9]{32}"))
        {cancellationToken.ThrowIfCancellationRequested();if(!files.TryGetValue(hash.Value,out var list))files[hash.Value]=list=[];list.Add(file);}
    }
    public List<string> Resolve(IEnumerable<string> keys)
    {
        var wanted=keys.ToHashSet(StringComparer.Ordinal);var result=new List<string>();var seen=new HashSet<int>();
        var resolved = new HashSet<string>(StringComparer.Ordinal);
        void Visit(int index)
        {
            if(!seen.Add(index))return;var e=entries[index];string iid=document.RootElement.GetProperty("m_InternalIds")[e.InternalId].GetString()!;
            if(iid.Contains(".bundle"))foreach(Match hash in Regex.Matches(iid,"[a-fA-F0-9]{32}"))
            {
                if(!files.TryGetValue(hash.Value,out var candidates))continue;
                string file=candidates.Distinct().OrderByDescending(x=>Path.GetFileName(x)=="__data").ThenByDescending(File.GetLastWriteTimeUtc).First();if(resolved.Add(file))result.Add(file);break;
            }
            if(e.DependencyBucket>=0&&e.DependencyBucket<buckets.Count)foreach(int child in buckets[e.DependencyBucket].Entries)Visit(child);
        }
        foreach(var bucket in buckets)if(bucket.Key!=null&&wanted.Contains(bucket.Key))foreach(int index in bucket.Entries)Visit(index);
        return result;
    }
}
