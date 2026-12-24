// 沿用原来的语法编号。标题含中文时另写标题，例句后接译文或同语种的浅白说法。
export const grammar = {
  'ja:〜た': {
    en: {
      meaning: 'past or completed action',
      detail: 'This verb ending places an action in the past. It can also signal that an action is complete. With some verbs the ending becomes だ.',
      example: '本を読んだ。 I read a book.',
    },
    ja: {
      meaning: '過去・完了',
      detail: '動詞の形を変えて「た」や「だ」をつける。すでに起きたことや終わったことを表す。',
      example: '本を読んだ。 私は本を読みました。',
    },
  },
  'ja:〜と（契机）': {
    en: {
      title: '〜と (when)',
      meaning: 'when one thing happens, another follows',
      detail: 'Put と after the plain present form of a verb. The second part often describes what the speaker discovers just then.',
      example: '外を見ると、雪が降っていた。 When I looked outside, it was snowing.',
    },
    ja: {
      title: '〜と（きっかけ）',
      meaning: '〜すると、そのとき',
      detail: '動詞の辞書形に「と」をつける。そのとき起きたことや気づいたことを後ろに続ける。',
      example: '外を見ると、雪が降っていた。 外を見たら、雪が降っていました。',
    },
  },
  'ja:〜ている': {
    en: {
      meaning: 'a continuing state',
      detail: 'The て form plus いる can describe the state left by an action, as when a window has been opened and remains open.',
      example: '窓が開いている。 The window is open.',
    },
    ja: {
      meaning: 'その状態が続いている',
      detail: '動詞のて形に「いる」をつける。動作のあとの状態が続いていることを表せる。',
      example: '窓が開いている。 窓が開いた状態です。',
    },
  },
  'ja:〜と云う': {
    en: {
      meaning: 'quote someone’s words',
      detail: 'Place と immediately after the words spoken. 云う is an older spelling of 言う.',
      example: '行くと言った。 They said they would go.',
    },
    ja: {
      meaning: '〜と言う',
      detail: '話した内容のあとに「と」を置く。「云う」は「言う」の古い書き方。',
      example: '行くと言った。 行くと話しました。',
    },
  },
  'ja:〜そうには見えない': {
    en: {
      meaning: 'doesn’t look as though…',
      detail: 'Attach そう to a verb stem to describe outward signs. には見えない denies that impression.',
      example: '怒っていそうには見えない。 They don’t look angry.',
    },
    ja: {
      meaning: '〜しそうに見えない',
      detail: '動詞のます形から「ます」を取って「そう」をつける。「には見えない」で、そのような様子はないと伝える。',
      example: '怒っていそうには見えない。 怒っているようには見えません。',
    },
  },
  'ja:〜な（感叹）': {
    en: {
      title: '〜な (exclamation)',
      meaning: 'an exclamation or realization',
      detail: 'A final な can voice a feeling to oneself. Listen for it at the end of a thought before と.',
      example: '今日は寒いな。 It’s so cold today!',
    },
    ja: {
      title: '〜な（感動）',
      meaning: '気持ちや気づき',
      detail: '文の終わりの「な」で、思ったことや感じたことを自分に言うように表す。',
      example: '今日は寒いな。 今日は本当に寒いですね。',
    },
  },
  'ja:〜のかね': {
    en: {
      meaning: 'is that so?',
      detail: 'の seeks an explanation. か makes it a question, and ね invites a response in a gentle, slightly old-fashioned way.',
      example: 'もう帰るのかね。 Are you going home already?',
    },
    ja: {
      meaning: '〜なのかな',
      detail: '「のか」に「ね」を添え、相手にやわらかくたずねる。少し古風な言い方。',
      example: 'もう帰るのかね。 もう帰るのですか。',
    },
  },
  'ja:〜ようにして': {
    en: {
      meaning: 'as if doing something',
      detail: 'A verb followed by ようにして describes the manner in which the next action is performed.',
      example: '隠れるようにして歩く。 They walked as if trying to hide.',
    },
    ja: {
      meaning: '〜するような様子で',
      detail: '「ようにして」の前に動詞を置き、後ろの動作をどんな様子でするか説明する。',
      example: '隠れるようにして歩く。 隠れるように歩きます。',
    },
  },
  'ja:〜て見る': {
    en: {
      meaning: 'try doing something',
      detail: 'Follow the て form with みる to try an action and see what happens. The auxiliary is usually written in kana today.',
      example: '食べてみる。 I’ll try a bite.',
    },
    ja: {
      meaning: '試しに〜する',
      detail: '動詞のて形に「みる」をつけ、試しにすることを表す。今はひらがなで書くことが多い。',
      example: '食べてみる。 試しに食べてみます。',
    },
  },
  'ja:〜とも': {
    en: {
      meaning: 'of course, certainly',
      detail: 'At the end of an answer, とも expresses firm agreement or assurance.',
      example: 'いいですとも。 Of course you can.',
    },
    ja: {
      meaning: 'もちろん〜だ',
      detail: '答えの最後に「とも」をつけ、自信をもって肯定する。',
      example: 'いいですとも。 もちろんいいですよ。',
    },
  },
  'ja:〜ながら': {
    en: {
      meaning: 'while doing something',
      detail: 'Attach ながら to the verb stem. The same person performs both actions, with the main action coming last.',
      example: '歌いながら歩く。 I sing as I walk.',
    },
    ja: {
      meaning: '〜しながら同時に',
      detail: '動詞のます形から「ます」を取って「ながら」をつける。二つの動作を同じ人が行い、中心の動作を後ろに置く。',
      example: '歌いながら歩く。 歌いながら歩きます。',
    },
  },
  'ja:〜である': {
    en: {
      meaning: 'a formal way to say “is”',
      detail: 'である often ends sentences in formal writing and narration. Its past form is であった.',
      example: 'これは事実である。 This is a fact.',
    },
    ja: {
      meaning: '〜だ、〜です',
      detail: '文章や説明で使う、改まった言い方。過去の形は「であった」。',
      example: 'これは事実である。 これは事実です。',
    },
  },
  'ja:〜たまま': {
    en: {
      meaning: 'with something left as it was',
      detail: 'A verb in the た form plus まま describes a state that stays unchanged during the next action.',
      example: '電気をつけたまま寝た。 I fell asleep with the light on.',
    },
    ja: {
      meaning: '〜した状態のままで',
      detail: '動詞のた形に「まま」をつける。あとの動作の間も状態が変わらないことを示す。',
      example: '電気をつけたまま寝た。 電気を消さずに寝ました。',
    },
  },
  'ja:〜んですもの': {
    en: {
      meaning: 'because, you see',
      detail: 'んです introduces an explanation. もの adds feeling, often when the speaker is defending a choice or appealing for understanding.',
      example: '知らなかったんですもの。 But I didn’t know!',
    },
    ja: {
      meaning: '〜なのだから',
      detail: '「んです」に「もの」を添え、理由を気持ちをこめて伝える。相手にわかってほしいときに使う。',
      example: '知らなかったんですもの。 知らなかったのですから。',
    },
  },
  'ja:〜たら': {
    en: {
      meaning: 'if or when',
      detail: 'Replace the final た or だ in a past form with たら or だら. The second part happens once the condition is met.',
      example: '着いたら電話して。 Call me when you arrive.',
    },
    ja: {
      meaning: 'もし〜なら、〜したあとで',
      detail: '動詞のた形に「ら」をつける。条件が満たされたときや、あることが終わったあとの話に使う。',
      example: '着いたら電話して。 着いたあとで電話してください。',
    },
  },
  'ja:〜て下さい': {
    en: {
      meaning: 'please do something',
      detail: 'Add ください to a verb in the て form to make a request. A familiar request may end with the て form alone.',
      example: '少し待って下さい。 Please wait a moment.',
    },
    ja: {
      meaning: '〜してほしい',
      detail: '動詞のて形に「ください」をつけて頼む。親しい相手にはて形だけで頼むこともある。',
      example: '少し待って下さい。 少しの間、待ってほしいです。',
    },
  },
  'ja:〜うちに': {
    en: {
      meaning: 'while something lasts',
      detail: 'うちに marks a span of time. Another event or a gradual change takes place within that span.',
      example: '話しているうちに夜になった。 Night fell while we were talking.',
    },
    ja: {
      meaning: '〜している間に',
      detail: 'ある状態や動作が続いている間に、別のことが起きたり変化したりする。',
      example: '話しているうちに夜になった。 話している間に夜になりました。',
    },
  },
  'ja:〜ていられますか': {
    en: {
      meaning: 'can you keep doing it?',
      detail: 'The potential of いる is いられる. Add ますか to ask if a person can maintain an action or state.',
      example: '一人で待っていられますか。 Can you wait on your own?',
    },
    ja: {
      meaning: '〜し続けられますか',
      detail: '「いる」を可能の形の「いられる」にする。その状態を続けられるかどうかをたずねる。',
      example: '一人で待っていられますか。 一人で待ち続けられますか。',
    },
  },
  'ja:〜たように': {
    en: {
      meaning: 'as if something had happened',
      detail: 'Use ように after the た form to compare an action or appearance to another event.',
      example: '夢を見たように覚えている。 I remember it as if it were a dream.',
    },
    ja: {
      meaning: 'まるで〜したかのように',
      detail: '動詞のた形に「ように」をつけ、別の出来事にたとえて様子を説明する。',
      example: '夢を見たように覚えている。 夢を見たかのように覚えています。',
    },
  },
  'ja:〜のほかに〜ない': {
    en: {
      meaning: 'no one or nothing except…',
      detail: 'Name the exception before のほかに and use a negative predicate to exclude all others.',
      example: '彼のほかに知る人はいない。 He’s the only one who knows.',
    },
    ja: {
      meaning: '〜以外にはない',
      detail: '「のほかに」の前に例外を置き、最後を打ち消しの形にしてほかにはないことを示す。',
      example: '彼のほかに知る人はいない。 知っているのは彼だけです。',
    },
  },
  'ja:〜以上は': {
    en: {
      meaning: 'given that…',
      detail: 'State a fact before 以上は, then draw a conclusion or say what someone is obliged to do.',
      example: '約束した以上は守る。 Since I promised, I’ll keep my word.',
    },
    ja: {
      meaning: '〜なのだから',
      detail: '「以上は」の前に事実を置き、後ろにそこから考えられる結論や、すべきことを続ける。',
      example: '約束した以上は守る。 約束したのだから守ります。',
    },
  },
  'ja:〜そうなものだ': {
    en: {
      meaning: 'one would expect…',
      detail: 'This pattern describes a reasonable expectation. It often hints that reality falls short of it.',
      example: 'もう来てもよさそうなものだ。 You’d think they’d be here by now.',
    },
    ja: {
      meaning: '〜してもよさそうだ',
      detail: '当然そうなるだろうという予想を表す。実際には違うという気持ちがこもることが多い。',
      example: 'もう来てもよさそうなものだ。 そろそろ来るころだと思います。',
    },
  },
  'ja:〜れる／られる（被动）': {
    en: {
      title: '〜れる／られる (passive)',
      meaning: 'the passive voice',
      detail: 'れる or られる turns attention to the person or thing affected by the action. The person doing it can be marked with に.',
      example: '昔から美しいと言われている。 People have long called it beautiful.',
    },
    ja: {
      title: '〜れる／られる（受け身）',
      meaning: '〜される',
      detail: '動作を受ける側を主語にする。動作をする側を示すときは「に」を使うことがある。',
      example: '昔から美しいと言われている。 昔から美しいと言われています。',
    },
  },
  'ja:〜たり〜たり': {
    en: {
      meaning: 'do things such as…',
      detail: 'Add り to the た form to give examples of actions. A final する carries the tense.',
      example: '泣いたり笑ったりする。 They laugh and cry in turn.',
    },
    ja: {
      meaning: 'いくつかの例をあげる',
      detail: '動詞のた形に「り」をつけて、いくつかの動作を例として並べる。最後の「する」で時を表す。',
      example: '泣いたり笑ったりする。 泣くことも笑うこともあります。',
    },
  },
  'ja:〜ような': {
    en: {
      meaning: 'like, resembling',
      detail: 'ような comes directly before the noun it describes. A noun used for comparison takes の before ような.',
      example: '夢のような話。 A story like a dream.',
    },
    ja: {
      meaning: '〜に似た',
      detail: '「ような」のあとに説明したい名詞を置く。たとえるものが名詞なら「のような」にする。',
      example: '夢のような話。 夢に似た、不思議な話です。',
    },
  },
  'ja:まだ〜ない': {
    en: {
      meaning: 'not yet',
      detail: 'まだ with a negative describes something that has not happened up to now but may happen later.',
      example: 'まだ食べていない。 I haven’t eaten yet.',
    },
    ja: {
      meaning: '今のところ〜していない',
      detail: '「まだ」と打ち消しを組み合わせる。これからそうなる可能性を残した言い方。',
      example: 'まだ食べていない。 今のところ食べていません。',
    },
  },
  'ja:〜か（间接疑问）': {
    en: {
      title: '〜か (indirect question)',
      meaning: 'a question inside a sentence',
      detail: 'か marks the end of an embedded question. It often comes before verbs of knowing, asking or remembering.',
      example: 'どこへ行ったか知らない。 I don’t know where they went.',
    },
    ja: {
      title: '〜か（間接疑問）',
      meaning: '文の中に入った問い',
      detail: '「か」で問いの終わりを示す。そのあとに「知る」「聞く」「覚えている」などを続けられる。',
      example: 'どこへ行ったか知らない。 どこへ行ったのかわかりません。',
    },
  },
  'ja:〜だけは': {
    en: {
      meaning: 'at least this one thing',
      detail: 'だけ limits the scope. は sets the chosen item apart from the others.',
      example: '名前だけは覚えている。 At least I remember the name.',
    },
    ja: {
      meaning: 'せめてこれだけは',
      detail: '「だけ」で範囲をしぼり、「は」でほかのものと区別して取り上げる。',
      example: '名前だけは覚えている。 名前だけは忘れていません。',
    },
  },
  'ja:〜というもの': {
    en: {
      meaning: 'the thing called…',
      detail: 'Attach というもの to a name to present something as a kind or category. It can make a familiar thing sound new.',
      example: '雪というものを見た。 I saw this thing called snow.',
    },
    ja: {
      meaning: '〜と呼ばれるもの',
      detail: '名前のあとに「というもの」をつけ、ある種類のものとして取り上げる。初めて知る感じが出ることもある。',
      example: '雪というものを見た。 雪と呼ばれるものを見ました。',
    },
  },
  'en:非限制性定语从句 , who …': {
    en: {
      title: 'Nonrestrictive relative clause with “who”',
      meaning: 'extra information about a person',
      detail: 'Put a clause beginning with “who” between commas. The reader already knows who the person is, and the clause adds a detail.',
      example: 'My aunt, who lives in Paris, is a painter. My aunt lives in Paris. She paints pictures.',
    },
    ja: {
      title: '非制限用法の who',
      meaning: '人についての補足説明',
      detail: 'コンマで区切った who の節で、すでに誰かわかっている人について情報を加える。',
      example: 'My aunt, who lives in Paris, is a painter. パリに住んでいる私のおばは画家です。',
    },
  },
  'en:for 表原因': {
    en: {
      title: '“for” giving a reason',
      meaning: 'because',
      detail: 'After a comma, “for” can introduce a full clause explaining the reason for the first statement. It is common in storytelling.',
      example: 'He was tired, for he had walked all day. He had walked all day, so he was tired.',
    },
    ja: {
      title: '理由を表す for',
      meaning: 'なぜなら〜だから',
      detail: 'コンマのあとの for が、前の文の理由を表す節を導く。物語でよく使われる。',
      example: 'He was tired, for he had walked all day. 彼は一日中歩いたので疲れていました。',
    },
  },
  'en:had to be done': {
    en: {
      meaning: 'something needed to be done',
      detail: '“Had to” expresses a past necessity. “Be” plus a past participle puts the focus on the thing receiving the action.',
      example: 'The door had to be repaired. Someone needed to fix the door.',
    },
    ja: {
      meaning: '〜される必要があった',
      detail: 'had to は過去の必要を表す。be のあとに過去分詞を置き、動作を受けるものを主語にする。',
      example: 'The door had to be repaired. ドアは修理する必要がありました。',
    },
  },
  'en:nothing but': {
    en: {
      meaning: 'only',
      detail: 'Here “but” means “except.” Together the words exclude every possibility except the one that follows.',
      example: 'He drinks nothing but water. He only drinks water.',
    },
    ja: {
      meaning: '〜だけ',
      detail: 'ここでの but は「〜以外」の意味。nothing と合わせると、後ろに続くものだけに限られる。',
      example: 'He drinks nothing but water. 彼は水しか飲みません。',
    },
  },
  'en:begin to do': {
    en: {
      meaning: 'start doing something',
      detail: '“Begin” followed by “to” and a verb marks the start of an action or a change of state.',
      example: 'It began to rain. It started raining.',
    },
    ja: {
      meaning: '〜し始める',
      detail: 'begin のあとに to と動詞の原形を置く。動作や状態の変化が始まることを表す。',
      example: 'It began to rain. 雨が降り始めました。',
    },
  },
  'en:be / get tired of doing': {
    en: {
      meaning: 'feel bored or fed up with something',
      detail: '“Of” takes a noun or an -ing form. “Get tired of” emphasizes the change into that feeling.',
      example: 'I am tired of waiting. I’m fed up with waiting.',
    },
    ja: {
      meaning: '〜するのに飽きる',
      detail: 'of のあとには名詞や動名詞を置く。get tired of は、だんだん飽きていく変化を表す。',
      example: 'I am tired of waiting. 待つのにうんざりです。',
    },
  },
  'en:had + 过去分词': {
    en: {
      title: 'had + past participle',
      meaning: 'already happened by a past time',
      detail: 'Use “had” plus the past participle to look back from one point in the past to an earlier event.',
      example: 'He had left before I came. He left first. I arrived later.',
    },
    ja: {
      title: 'had + 過去分詞',
      meaning: '過去のある時点より前に〜した',
      detail: 'had と過去分詞を使い、過去のある時点から、さらに前の出来事を振り返る。',
      example: 'He had left before I came. 私が来る前に彼はもう帰っていました。',
    },
  },
  'en:whether …': {
    en: {
      meaning: 'if something is true or not',
      detail: '“Whether” introduces a yes-or-no question inside a sentence. Keep the subject before the verb.',
      example: 'I wonder whether it is true. Is it true? I’m not sure.',
    },
    ja: {
      meaning: '〜かどうか',
      detail: 'whether で、答えが「はい」か「いいえ」になる問いを文の中に入れる。主語、動詞の順に並べる。',
      example: 'I wonder whether it is true. 本当なのだろうかと思います。',
    },
  },
  'en:be worth (doing)': {
    en: {
      meaning: 'be a good use of time or effort',
      detail: 'Follow “worth” with a noun or an -ing form. The subject is the thing you get something out of.',
      example: 'The book is worth reading. It’s a good idea to read this book.',
    },
    ja: {
      meaning: '〜するだけの価値がある',
      detail: 'worth のあとに名詞や動名詞を置く。時間や手間をかける価値があるものを主語にする。',
      example: 'The book is worth reading. その本は読む価値があります。',
    },
  },
  'en:nor did …': {
    en: {
      meaning: 'didn’t do it either',
      detail: 'After a negative statement, start the next clause with “nor.” Put the auxiliary before the subject, then use the base form of the verb after “did.”',
      example: 'He did not speak, nor did I. Neither of us spoke.',
    },
    ja: {
      meaning: '〜もまた…しなかった',
      detail: '否定の文に続けて nor を文頭に置くと、助動詞が主語の前に出る。did を使ったときは動詞を原形にする。',
      example: 'He did not speak, nor did I. 彼は何も言わず、私も何も言いませんでした。',
    },
  },
}
