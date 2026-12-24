# 第三方的画面库

新面板用 Preact 加 htm 画画面。Orca 的网页面板只能导入插件自己文件夹里的文件，所以把库拷进来，一个文件，不用打包。

| | |
| --- | --- |
| 文件 | `preact-htm.mjs` |
| 来源 | npm 包 `htm` 的 `preact/standalone.module.js`，原样拷贝，没有改动 |
| 版本 | htm 3.1.1。里面带着打包 htm 时用的 Preact 10（具体是 10 的哪一个小版本，文件里没有写） |
| 校验值（SHA-256） | `72284e8e9079c87817145df1110f74e8a2aa040b2fc384922e18dfcb46fc1fd7` |
| 大小 | 13194 字节 |
| 许可 | htm：Apache-2.0，全文在 `LICENSE-htm.txt`。Preact：MIT，全文在 `LICENSE-preact.txt` |

`preact-htm.d.mts` 是我们自己写的类型说明，只写了用到的那几样。

## 怎么换版本

```bash
npm pack htm@<版本>            # 在一个临时文件夹里
tar -xzf htm-<版本>.tgz
cp package/preact/standalone.module.js src/view/lib/preact-htm.mjs
sha256sum src/view/lib/preact-htm.mjs   # 把上面的校验值和版本一起改掉
```

换了以后跑一遍 `orca plugin test .`，再在真的 Orca 里打开面板看一眼。
