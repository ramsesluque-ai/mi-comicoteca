import unittest,tempfile
from catalog import *
class CatalogTest(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory()
  self.addCleanup(self.tmp.cleanup)
  self.root=Path(self.tmp.name)
  self.g=['Fórum','La Patrulla-X','','','']
 def seed(self,n,wrong=False):
  g,n,r,url=next(candidates([(self.g,str(n))]))
  paper='Panini' if wrong else 'Forum'
  cache(self.root,url).write_text(f'<title>La Patrulla-X vol.1 nº {n} - {paper}</title><table><tr><th>Junio 1986</th></tr><tr><th>Traducción</th></tr><tr><td>A</td></tr></table><img src="portadas/{Path(url).stem}.jpg">')
  Image.new('RGB',(300,450),'blue').save(cache(self.root,UM+'portadas/'+Path(url).stem+'.jpg'),'JPEG')
 def test_series(self):
  self.assertEqual(publisher('Cómics Fórum'),publisher('Planeta / DeAgostini'))
  self.assertNotEqual(publisher('Panini'),publisher('Fórum'))
  self.assertEqual(split_series('Patrulla-X, Vol. II'),split_series('Patrulla X Vol 2'))
  self.assertEqual(len(list(candidates([(['Planeta / DeAgostini','Conan el Bárbaro','2','','1998'],'1')]))),1)
  self.assertFalse(list(candidates([(['Fórum','Spawn Vol 1','2','',''],'2')])))
 def test_evidence(self):
  for i in [1,2,4]:self.seed(i)
  self.assertFalse(list(identify([(self.g,'1|2|4')],self.root,self.root)))
  self.seed(3,True)
  self.assertFalse(list(identify([(self.g,'1|2|3|4')],self.root,self.root)))
  self.seed(3)
  a=list(identify([(self.g,'1|2|3|4|5')],self.root,self.root))
  self.assertEqual(len(a),4)
  self.assertTrue(all(not r[4] and r[2]['publicationDate']=='1986-06' for r in a))
 def test_private_fields_and_ambiguity(self):
  row=dict(id='test',publisher=self.g[0],catalogHeader=self.g[1],issueNr=3,coverKey='mine',notes='private',authors={'writer':'Manual'})
  data=[[self.g,'3',{'notes':'private','pages':'32'},{'artist':'Dibujo','writer':'Fuente'},'url','source']]
  self.assertFalse(list(master_plan([row,row],data)))
  self.assertEqual(next(master_plan([row],data))['missing'],{'authors':{'artist':'Dibujo'},'pages':'32'})
 def test_no_guessing(self):
  self.assertFalse(list(candidates([(['Fórum','La Patrulla X','','','1996'],'1')])))
  self.assertFalse(list(candidates([(self.g,'2A|0|extra')])))
if __name__=='__main__':unittest.main()
