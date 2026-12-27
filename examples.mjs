const scene=(irradiance,temperature=25,window=[0,700],drop=.5)=>({irradiance,temperature,drop,window})
export const examples={
  roof:scene([1000,1000,1000,450,450,200,1000,1000,1000],25,[105,180]),
  edge:scene([1000,1000,250]),
  uniform:scene([1000,1000,1000]),
  warm:scene([900,800,650,400,200,100,100,100,80],55,[35,110]),
  dark:scene([900,900,0,200,200,0],32,[30,70]),
  blocked:scene([300,300,500],55,[80,140])
}
