using System;
using System.IO;
using System.Reflection;

#if OLD
[assembly: AssemblyFileVersion("0.16.13.0")]
#elif CI_BUILD
[assembly: AssemblyFileVersion("0.16.14.42")]
#else
[assembly: AssemblyFileVersion("0.16.14.0")]
#endif

// Stand-in only. Leave a receipt outside the fake installation so the test
// can check exactly what the launcher passed to the child, including empty args.
static class FakeWorkbench
{
    static void Main(string[] args)
    {
        var path = Environment.GetEnvironmentVariable("TEST_WORKBENCH_RECEIPT");
        if (!File.Exists("icudtl.dat")) return;
        var lines = new string[args.Length + 1];
        lines[0] = Environment.CurrentDirectory;
        Array.Copy(args, 0, lines, 1, args.Length);
        File.WriteAllLines(path + ".tmp", lines);
        File.Move(path + ".tmp", path);
    }
}
